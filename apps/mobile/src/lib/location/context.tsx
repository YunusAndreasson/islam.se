// Resolves the coordinate prayer times are computed for, from the user's location
// settings: an explicit manual city, or the device's GPS position with graceful
// fallbacks (cached fix → Stockholm) so times are always shown, even offline or
// before a permission prompt is answered.
import { requestPrayerLocation } from '@/lib/location/request';
import * as Location from 'expo-location';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import type { PermissionSource } from '@/lib/analytics';
import { trackPermissionPrompt, trackPermissionResult } from '@/lib/analytics/permission-events';
import { useFirstRunGpsPolicy, useOptionalIntroStatus } from '@/lib/intro-context';
import { isValidLatLng } from '@/lib/coordinates';
import { acceptedGpsForResume, withinGpsHandoff } from '@/lib/first-run';
import { useSettings } from '@/lib/settings/context';
import type { LatLng } from '@/lib/prayer-times';
import type { SwedishPlace } from '@/lib/places/data';
import { allowsAutomaticGps, keepGpsFallback, readStoredFix, writeCachedFix } from './gps-cache';
import { toLocationPermissionState, type LocationPermissionState } from './permission';
import { PlaceSearchProvider } from './place-search';
import { type LocationSource, resolveLocation } from './resolve';

// Disk coordinates have no capture time. Only a fix confirmed this session
// can be current, and a long foreground session also needs to follow travel.
const QUICK_RESUME_MS = 2 * 60_000;
const GPS_REFRESH_MS = 30 * 60_000;

type GpsReading = { coords: LatLng; confirmedAt: number | null };

function asCached(reading: GpsReading | null): GpsReading | null {
  return reading?.confirmedAt == null ? reading : { ...reading, confirmedAt: null };
}

interface LocationContextValue {
  /** The coordinate to compute prayer times for, given current settings. */
  coords: LatLng;
  /** A human label for `coords` (city name in manual mode, the snapped place
   *  in GPS mode, "Stockholm (standard)" while no fix is in). */
  label: string;
  /** Where `coords` came from — drives the Inställningar status line. */
  source: LocationSource;
  /** The Swedish tätort `coords` snaps to (nearestPlace in GPS, the picked
   *  place in manual, the fallback in default). Drives the map marker label. */
  place: SwedishPlace | null;
  permissionStatus: LocationPermissionState;
  permissionBlocked: boolean;
  locationIsCached: boolean;
  /** Safe to replace persistent schedules with this coordinate. */
  locationReady: boolean;
}

/** Outcome of a refresh() call, so a caller can give the right feedback: `ok` = a fresh fix
 *  landed, `denied` = permission refused with another prompt available,
 *  `blocked` = permission must be changed in Settings, `error` = services off / timeout, `busy` = a fix was
 *  already in flight so this call was a no-op. Lets Inställningar buzz success vs warning
 *  correctly (and stop firing a success haptic on a denied permission). */
export type GpsOutcome = 'ok' | 'denied' | 'blocked' | 'error' | 'busy';

/** The volatile GPS-fetch status, split out of the main value so its frequent flips
 *  (every fix sets locating true→false) don't re-render the map / nav / sync consumers
 *  that only read the resolved coordinate. Only Inställningar consumes this. */
interface LocationStatusValue {
  /** True while a GPS fix is in flight. */
  locating: boolean;
  resumedCandidate: LatLng | null;
  dismissResumedCandidate: () => void;
  /** Re-request permission (if needed) and fetch a fresh GPS fix. Resolves to the outcome so
   *  the caller can pick success vs warning feedback; auto-acquire callers ignore it.
   *  `source` is the surface the tap came from, for the permission events. */
  refresh: (source: PermissionSource, onFix?: (coords: LatLng) => void, candidateOnly?: boolean) => Promise<GpsOutcome>;
  keepFirstRunFallback: () => Promise<void>;
  confirmFirstRunGps: (coords: LatLng) => void;
}

const LocationContext = createContext<LocationContextValue | null>(null);
const LocationStatusContext = createContext<LocationStatusValue | null>(null);

/** The foreground permission, read without asking; null when it cannot be read. */
async function readPermissionQuietly(): Promise<Location.LocationPermissionResponse | null> {
  try {
    return (await Location.getForegroundPermissionsAsync()) ?? null;
  } catch {
    return null;
  }
}

export function LocationProvider({ children }: { children: ReactNode }) {
  // Memoised by hand (every value and callback below), and uncompilable as written: the
  // three fix paths release their guard in `finally`, which the React Compiler cannot lower.
  'use no memo';
  const { settings, settingsReady } = useSettings();
  const { locationMode, manualLocation } = settings;

  const gpsPolicy = useFirstRunGpsPolicy();
  const introStatus = useOptionalIntroStatus();
  const [cacheReady, setCacheReady] = useState(false);
  const [confirmedFix, setConfirmedFix] = useState<LatLng | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [reading, setReading] = useState<GpsReading | null>(null);
  const confirmedAt = reading?.confirmedAt ?? null;
  const [resumedCandidate, setResumedCandidate] = useState<LatLng | null>(null);
  const resumeGeneration = useRef(0);
  const dismissResumedCandidate = useCallback(() => {
    resumeGeneration.current++;
    setResumedCandidate(null);
  }, []);
  const keepFirstRunFallback = useCallback(async () => {
    dismissResumedCandidate();
    await keepGpsFallback();
    setCacheReady(true);
    setConfirmedFix(null);
    setReading(null);
  }, [dismissResumedCandidate]);
  const confirmFirstRunGps = useCallback((fix: LatLng) => {
    dismissResumedCandidate();
    setConfirmedFix(fix);
    setReading({ coords: fix, confirmedAt: Date.now() });
    writeCachedFix(fix);
  }, [dismissResumedCandidate]);
  const [permissionStatus, setPermissionStatus] = useState<LocationPermissionState>('undetermined');
  const [locating, setLocating] = useState(false);
  // Guards against overlapping fixes (e.g. mount effect + a manual refresh).
  const inFlight = useRef(false);
  const refreshActiveGps = useRef<(() => void) | null>(null);

  // The fix itself, once permission is known to be granted. Shared by both entry
  // points below so the prompting and non-prompting paths can never drift.
  const fetchFix = useCallback(async (
    mayShowUserSettingsDialog: boolean,
    onFix?: (coords: LatLng) => void,
    candidateOnly?: boolean,
    isCurrent: () => boolean = () => true,
  ): Promise<GpsOutcome> => {
    setLocating(true);
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<GpsOutcome>((resolve) => {
        timer = setTimeout(() => {
          expired = true;
          resolve('error');
        }, 20_000);
      });
      const acquire = async (): Promise<GpsOutcome> => {
        // Only show a recent, city-level preview while obtaining the fresh fix.
        const last = await Location.getLastKnownPositionAsync({
          maxAge: 5 * 60_000,
          requiredAccuracy: 1_000,
        }).catch(() => null);
        if (expired || !isCurrent()) return 'error';
        const lastCoords = last
          ? { latitude: last.coords.latitude, longitude: last.coords.longitude }
          : null;
        if (!candidateOnly && isValidLatLng(lastCoords)) {
          // On a quick resume the OS preview may predate our own fix. Keep
          // the confirmed city on screen while the fresh request runs.
          setReading(prev => prev?.confirmedAt != null ? prev : { coords: lastCoords, confirmedAt: null });
        }

        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.LocationAccuracy.Balanced,
          mayShowUserSettingsDialog,
        });
        // Native one-shot requests cannot be cancelled. Never let a timed-out
        // request replace coordinates obtained by a later refresh.
        if (expired || !isCurrent()) return 'error';
        const next = { latitude: current.coords.latitude, longitude: current.coords.longitude };
        const accuracy = current.coords.accuracy;
        if (!isValidLatLng(next) || (accuracy != null && (!Number.isFinite(accuracy) || accuracy < 0))) return 'error';
        const captured = current.timestamp ?? Date.now();
        if (!Number.isFinite(captured) || Date.now() - captured >= GPS_REFRESH_MS) return 'error';
        onFix?.(next);
        if (!candidateOnly) {
          setReading({ coords: next, confirmedAt: Math.min(Date.now(), captured) });
          writeCachedFix(next);
        }
        return 'ok';
      };
      const outcome = await Promise.race([acquire(), timeout]);
      if (isCurrent() && !candidateOnly && outcome !== 'ok') setReading(asCached);
      return outcome;
    } catch {
      if (isCurrent() && !candidateOnly) setReading(asCached);
      return 'error';
    } finally {
      expired = true;
      clearTimeout(timer);
      setLocating(false);
    }
  }, []);

  /** Prompts. Call ONLY from an explicit gesture — Inställningar's "Uppdatera plats"
   *  row, the introduction's location step, or the map's location soft-ask card. See
   *  acquireIfPermitted for why. */
  const acquireGps = useCallback(async (source: PermissionSource, onFix?: (coords: LatLng) => void, candidateOnly?: boolean): Promise<GpsOutcome> => {
    if (inFlight.current) return 'busy';
    inFlight.current = true;
    try {
      // Read first, without asking, only to know whether the request below will put the OS
      // dialog on screen: an answered permission (granted, or refused for good) comes back
      // without one, and Permission Prompt Shown must mean the dialog really appeared. A
      // failed read just means not knowing; the request still decides.
      if (candidateOnly && gpsPolicy === 'explicit') await keepFirstRunFallback();
      const before = await readPermissionQuietly();
      const prompted = before !== null && !before.granted && before.canAskAgain !== false;
      if (prompted) trackPermissionPrompt('location', source);
      // Await the permission first so no state is set synchronously inside the
      // effect that calls this (keeps the effect side-effect-free on entry).
      const perm = await requestPrayerLocation();
      trackPermissionResult('location', source, perm.granted, prompted);
      setPermissionStatus(perm.granted ? 'granted' : 'denied');
      setPermissionBlocked(!perm.granted && perm.canAskAgain === false);
      if (!perm.granted) {
        setReading(asCached);
        return perm.canAskAgain === false ? 'blocked' : 'denied';
      }
      return await fetchFix(true, onFix, candidateOnly);
    } catch {
      if (!candidateOnly) setReading(asCached);
      return 'error';
    } finally {
      inFlight.current = false;
    }
  }, [fetchFix, gpsPolicy, keepFirstRunFallback]);

  /** Reads the permission WITHOUT prompting and fetches a fix only if it is already
   *  granted. This is what the mount effect calls.
   *
   *  It used to call acquireGps, which meant the OS location dialog fired from a mount
   *  effect: on a first launch it landed on top of the daybreak intro, asking about a
   *  screen the user had not seen yet, and a reflexive "Don't allow" is permanent. The
   *  map now offers a soft-ask card instead (components/map/LocationHint), whose button
   *  is the one thing in the app that prompts. Until then the cached fix and the
   *  Stockholm fallback already keep times on screen, so nothing is blank meanwhile. */
  const acquireIfPermitted = useCallback(async (isCurrent: () => boolean, reuseRecent: boolean): Promise<void> => {
    if (inFlight.current || !isCurrent()) return;
    inFlight.current = true;
    const generation = resumeGeneration.current;
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!isCurrent()) return;
      // `granted: false` covers BOTH "not asked yet" and "refused", and conflating them
      // would make the map show a denied-state card to someone who was never asked.
      setPermissionStatus(toLocationPermissionState(perm));
      setPermissionBlocked(!perm.granted && perm.canAskAgain === false);
      if (!perm.granted) {
        setReading(asCached);
        return;
      }
      if (!await allowsAutomaticGps() || !isCurrent()) return;
      if (reuseRecent) return;
      // Returning from Android's accuracy settings also triggers this refresh.
      // Only a reader-initiated lookup may open that system dialog.
      if (gpsPolicy === 'fresh') {
        const accepted = await acceptedGpsForResume();
        if (!isCurrent()) return;
        await fetchFix(false, fix => {
          if (!isCurrent() || generation !== resumeGeneration.current) return;
          if (withinGpsHandoff(accepted, fix)) confirmFirstRunGps(fix);
          else setResumedCandidate(fix);
        }, true, isCurrent);
      } else await fetchFix(false, undefined, false, isCurrent);
    } catch {
      if (isCurrent()) setReading(asCached);
    } finally {
      inFlight.current = false;
      // Switching back to GPS during an obsolete request skipped the new
      // subscription's first refresh. Let that subscription take over now.
      if (!isCurrent()) refreshActiveGps.current?.();
    }
  }, [confirmFirstRunGps, fetchFix, gpsPolicy]);

  // Seed from the cached fix on mount so GPS mode shows times before a new fix.
  useEffect(() => {
    let active = true;
    let retry: ReturnType<typeof AppState.addEventListener> | undefined;
    // Until this is ready nothing is scheduled, so what the phone already holds stays as it is.
    const seedWhenOpened = () => {
      retry = AppState.addEventListener('change', state => {
        if (state !== 'active') return;
        retry?.remove();
        void seed();
      });
    };
    async function seed() {
      try {
        const cached = await readStoredFix();
        if (!active) return;
        // A damaged position is the open app's to replace. iOS mounts this tree in the
        // background too, and there it would move every reminder to the default place unseen.
        if (cached === undefined && AppState.currentState === 'background') return seedWhenOpened();
        if (cached) setReading(prev => prev ?? { coords: cached, confirmedAt: null });
        setCacheReady(true);
      } catch {
        // Preserve the installed schedule if the database is temporarily locked.
        if (active) seedWhenOpened();
      }
    }
    void seed();
    return () => {
      active = false;
      retry?.remove();
    };
  }, []);

  const previousPolicy = useRef(gpsPolicy);
  const hasFreshConfirmation = useEffectEvent((maxAge: number) => {
    if (confirmedAt === null) return false;
    const age = Date.now() - confirmedAt;
    return age >= 0 && age < maxAge;
  });
  // Mount, resume and expiry share one permission check and in-flight guard.
  // Expiry changes the reading, so the request belongs to this subscription
  // and must survive cleanup of the timer effect below.
  useEffect(() => {
    const leavingIntro = previousPolicy.current !== 'normal' && gpsPolicy === 'normal';
    previousPolicy.current = gpsPolicy;
    if (!settingsReady || locationMode !== 'gps' || gpsPolicy === 'explicit') return;
    let current = true;
    // A background notification refresh can mount the whole tree. Check again
    // after each await so a slow permission/cache read cannot start GPS on exit.
    const isCurrent = () => current && AppState.currentState !== 'background';
    const refresh = () => { void acquireIfPermitted(isCurrent, false); };
    refreshActiveGps.current = refresh;
    // Finishing the intro switches policies. An immediate second GPS fix can
    // replace the coordinate the reader just confirmed before the grant saves.
    if (!leavingIntro || !hasFreshConfirmation(GPS_REFRESH_MS)) refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // Always recheck permission, including after a visit to system settings.
      // Only a recent confirmed fix can replace a passive one-shot request.
      void acquireIfPermitted(isCurrent, gpsPolicy === 'normal' && hasFreshConfirmation(QUICK_RESUME_MS));
    });
    return () => {
      current = false;
      refreshActiveGps.current = null;
      sub.remove();
    };
  }, [settingsReady, locationMode, gpsPolicy, acquireIfPermitted]);

  useEffect(() => {
    if (!settingsReady || locationMode !== 'gps' || gpsPolicy !== 'normal' || permissionStatus !== 'granted') return;
    const refresh = () => {
      if (AppState.currentState === 'active') refreshActiveGps.current?.();
    };
    if (confirmedAt === null) {
      const retry = setInterval(refresh, GPS_REFRESH_MS);
      return () => clearInterval(retry);
    }
    // Mark an expired fix even if the app went to sleep. The foreground
    // listener above handles returning from sleep and system settings.
    const timer = setTimeout(() => {
      setReading(asCached);
      refresh();
    }, Math.max(0, confirmedAt + GPS_REFRESH_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [settingsReady, locationMode, gpsPolicy, permissionStatus, confirmedAt]);

  // Single source of truth for the manual → GPS → Stockholm resolution, shared with
  // the home-screen widget's timeline builder via ./resolve so the two never drift.
  const readingCoords = gpsPolicy === 'normal' ? reading?.coords ?? null : confirmedFix;
  const resolved = useMemo(
    () => resolveLocation(locationMode, manualLocation, readingCoords),
    [locationMode, manualLocation, readingCoords],
  );

  // The map can paint a placeholder immediately. Native schedules must wait
  // until we know the fallback is intentional or a real coordinate is ready.
  const locationReady = resolved.source !== 'default' ||
    (cacheReady && !reading && introStatus !== 'unknown');
  const value = useMemo<LocationContextValue>(
    () => ({
      ...resolved, permissionStatus, permissionBlocked, locationReady,
      locationIsCached: resolved.source === 'gps' && confirmedAt === null,
    }),
    [resolved, permissionStatus, permissionBlocked, confirmedAt, locationReady],
  );

  const status = useMemo<LocationStatusValue>(
    () => ({ locating, refresh: acquireGps, confirmFirstRunGps, keepFirstRunFallback, resumedCandidate, dismissResumedCandidate }),
    [locating, acquireGps, confirmFirstRunGps, keepFirstRunFallback, resumedCandidate, dismissResumedCandidate],
  );

  return (
    <LocationContext value={value}>
      <LocationStatusContext value={status}>
        <PlaceSearchProvider>{children}</PlaceSearchProvider>
      </LocationStatusContext>
    </LocationContext>
  );
}

export function useLocation(): LocationContextValue {
  const ctx = useContext(LocationContext);
  if (!ctx) {
    throw new Error('useLocation must be used within a LocationProvider');
  }
  return ctx;
}

/** The GPS-fetch status + refresh action, in its own context so its frequent flips
 *  don't re-render the resolved-coordinate consumers. Used by Inställningar. */
export function useLocationStatus(): LocationStatusValue {
  const ctx = useContext(LocationStatusContext);
  if (!ctx) {
    throw new Error('useLocationStatus must be used within a LocationProvider');
  }
  return ctx;
}
