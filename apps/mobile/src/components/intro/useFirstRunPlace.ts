// How the first run settles on a place: a town from the list, or the reader's own position.
//
// The rules are older than the screen that now shows them and are kept as they were:
//   • Nothing is written before a durable marker says a first run is in progress
//     (saveIntroStep). A settings blob without that marker reads as an install that predates
//     the introduction, and the next launch would skip it (see lib/intro).
//   • A GPS fix is a CANDIDATE until the reader has seen where it puts them. Inside the
//     Swedish catalogue that is the next beat, which names the town; outside it, the reader
//     is asked first, because the nearest Swedish town would be a wrong answer stated as fact.
//   • A refusal is an answer. Nothing asks twice, and a permission the OS will no longer ask
//     for becomes a link to the system's own settings.
import { getForegroundPermissionsAsync } from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ANALYTICS_EVENTS, analytics } from '@/lib/analytics';
import { acceptedGpsForResume, clearReminderDraft, readReminderDraft, reminderPlace, saveReminderDraft } from '@/lib/first-run';
import { hapticSuccess, hapticWarning } from '@/lib/haptics';
import { saveIntroStep } from '@/lib/intro';
import { useIntro } from '@/lib/intro-context';
import { useLocation, useLocationStatus } from '@/lib/location/context';
import { ABROAD_DISTANCE_KM } from '@/lib/location/resolve';
import type { SwedishPlace } from '@/lib/places/data';
import { namedPlace, nearestPlace } from '@/lib/places/nearest';
import type { LatLng } from '@/lib/prayer-times';
import { useSettings } from '@/lib/settings/context';
import { useHapticFeedback } from '@/lib/useHapticFeedback';

const SAVE_FAILED = 'Det gick inte att spara. Försök igen.';

export function useFirstRunPlace(onPlaced: () => void) {
  const { source } = useLocation();
  const { locating, refresh, confirmFirstRunGps, keepFirstRunFallback, resumedCandidate, dismissResumedCandidate } = useLocationStatus();
  const { settings, update } = useSettings();
  const { status, replaying } = useIntro();
  const beginFeedback = useHapticFeedback();
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [requestedFix, setRequestedFix] = useState<LatLng | null>(null);
  // Every action claims the next number. An answer that arrives for an older claim (a slow
  // fix after the reader picked a town instead) is dropped.
  const intent = useRef(0);
  const locatingRequest = useRef(false);
  useEffect(() => () => { intent.current += 1; }, []);

  // A fix that arrived while the app was away, for a reader who had already chosen GPS and
  // has since moved: theirs to accept, never applied silently.
  const pendingTravel = status === 'pending' && settings.locationMode === 'gps' ? resumedCandidate : null;
  const travelFix = requestedFix ?? pendingTravel;

  // Back from the system's settings with the permission restored: withdraw the dead end.
  useEffect(() => {
    if (!blocked) return;
    let current = true;
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      void getForegroundPermissionsAsync().then(permission => {
        if (current && (permission.granted || permission.canAskAgain)) {
          setBlocked(false);
          setError('');
        }
      }).catch(() => {});
    });
    return () => { current = false; sub.remove(); };
  }, [blocked]);

  async function persist(step: number) {
    if (replaying || status !== 'pending' || await saveIntroStep(step)) return true;
    setError(SAVE_FAILED);
    return false;
  }

  async function pick(place: SwedishPlace) {
    const claim = ++intent.current;
    if (!await persist(1) || claim !== intent.current) return;
    dismissResumedCandidate();
    setRequestedFix(null);
    void clearReminderDraft();
    update({ locationMode: 'manual', manualLocation: namedPlace(place) });
    void analytics.track(ANALYTICS_EVENTS.LOCATION_SET, { source: 'manual', context: 'intro' });
    setError('');
    onPlaced();
  }

  async function acceptFix(fix: LatLng, feedback = beginFeedback()) {
    const claim = ++intent.current;
    if (!await persist(2) || claim !== intent.current) return;
    if (fix === pendingTravel) {
      // The reader explicitly accepted a different place. Carry the exact reminder
      // selection across that decision before publishing the new coordinate.
      const previous = await acceptedGpsForResume();
      const mask = previous && await readReminderDraft(reminderPlace(settings, previous));
      if (claim !== intent.current) return;
      try {
        if (mask) await saveReminderDraft(reminderPlace(settings, fix), mask);
      } catch { setError(SAVE_FAILED); return; }
    } else await clearReminderDraft();
    if (claim !== intent.current) return;
    confirmFirstRunGps(fix);
    setRequestedFix(null);
    feedback(hapticSuccess);
    update({ locationMode: 'gps' });
    void analytics.track(ANALYTICS_EVENTS.LOCATION_SET, { source: 'gps', context: 'intro' });
    setError('');
    onPlaced();
  }

  /** The one call in the first run that can put the OS location dialog on screen. */
  async function locate() {
    if (locatingRequest.current) return;
    locatingRequest.current = true;
    const feedback = beginFeedback();
    const claim = ++intent.current;
    setError('');
    let fix: LatLng | undefined;
    const result = await refresh('intro', coords => { fix = coords; }, true);
    locatingRequest.current = false;
    if (claim !== intent.current || result === 'busy') return;
    setBlocked(result === 'blocked');
    if (result === 'ok' && fix) {
      if (nearestPlace(fix.latitude, fix.longitude).distanceKm > ABROAD_DISTANCE_KM) setRequestedFix(fix);
      else await acceptFix(fix, feedback);
    } else {
      feedback(hapticWarning);
      // A »no« is an answer, not a fault: it gets the sentence `blocked` has, and the button stays.
      setError(result === 'blocked' ? '' : result === 'denied' ? 'Appen har inte tillgång till din plats.' : 'Det gick inte att hämta din plats.');
    }
  }

  /** Put a pending fix aside: the reader chose to look for a town instead. */
  function declineFix() {
    intent.current += 1;
    dismissResumedCandidate();
    setRequestedFix(null);
    setError('');
  }

  /** Leave without a place: the labelled default stays, and says so. Throws nothing; false
   *  means the choice could not be saved and the reader should be able to try again. */
  async function keepDefault() {
    const claim = ++intent.current;
    if (source === 'default' && !replaying && status === 'pending') {
      try { await keepFirstRunFallback(); }
      catch { setError(SAVE_FAILED); return false; }
    }
    return claim === intent.current;
  }

  return {
    error, blocked, locating, travelFix,
    /** The reader turned to something else (the town list): an answer still on its way, such
     *  as a slow fix, is no longer theirs to be moved by, nor is the last one's failure. */
    claim: () => { intent.current += 1; setError(''); },
    /** True when the fix on offer lies outside the Swedish catalogue. */
    abroad: !!travelFix && nearestPlace(travelFix.latitude, travelFix.longitude).distanceKm > ABROAD_DISTANCE_KM,
    pick, locate, acceptFix, declineFix, keepDefault,
    /** A durable first-run marker, for a detour that may write settings (the method screen). */
    persist,
  };
}
