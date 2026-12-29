import { addNetworkStateListener } from 'expo-network';
import { createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useDeviceClockRevision } from '@/lib/device-zone';
import { storage } from '@/lib/storage';
import type { LatLng } from '@/lib/prayer-times';
import { type Bundle, forecastExpiry, HOUR, localForecast, type Snapshot, validBundle, validSnapshot, validWindow } from './forecast';

// A development build can read a snapshot built on this machine (scripts/weather/build.mjs)
// before the Worker serves the format. Release builds have one endpoint.
const override = __DEV__ ? process.env.EXPO_PUBLIC_WEATHER_ENDPOINT : undefined;
const endpoint = override || 'https://islam.se/api/weather/v2/';
const key = 'weather:sweden:v2';
const retired = 'weather:sweden:v1';
const QUICK_RETURN_MS = 2 * 60_000;
// Each hourly run is 765 kB of the reader's data, which one icon on the map does not need.
const REUSE_MS = 3 * HOUR;
const RETRY_MS = [15_000, 60_000, 180_000];
// For each of the two files. The national one needs about 70 kbit/s to arrive in this time.
const TIMEOUT_MS = 90_000;

type ForecastCache = { bundle?: Bundle; checkedAt?: number };

// No place, clock or prayer data crosses this boundary.
export async function refresh(previous: Bundle | undefined, signal: AbortSignal,
  beforeGrid?: () => void): Promise<Bundle | undefined> {
  const response = await fetch(endpoint + 'sweden', {
    signal, headers: previous?.etag ? { 'If-None-Match': previous.etag } : {},
  });
  if (response.status === 304) {
    return previous && validWindow(previous.forecast, Date.now()) ? previous : undefined;
  }
  if (!response.ok) throw new Error('forecast ' + response.status);
  const forecast = await response.json();
  const now = Date.now();
  if (!validSnapshot(forecast, now) || (previous && validWindow(previous.forecast, now)
    && forecast.created < previous.forecast.created)) return;
  let grid = previous && previous.forecast.id === forecast.id ? previous.grid : undefined;
  if (!grid) {
    beforeGrid?.();
    const geometry = await fetch(endpoint + 'grid-' + forecast.id, { signal });
    if (!geometry.ok) throw new Error('forecast grid ' + geometry.status);
    grid = await geometry.json();
  }
  const next = { forecast, grid: grid!, etag: response.headers.get('etag') ?? '' };
  return validBundle(next, Date.now()) ? next : undefined;
}

function subscribeToForecast(cache: ForecastCache, fresh: boolean, setBundle: (value: Bundle) => void) {
  let previous = cache.bundle;
  let stopped = false;
  let failures = 0;
  // True from a failed request until its retry.
  let waiting = false;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let timeout: ReturnType<typeof setTimeout>;
  const due = (forecast: Snapshot, checked = 0) =>
    Math.min(forecastExpiry(forecast), Math.max(checked + HOUR, fresh ? 0 : forecast.created + REUSE_MS));
  async function update() {
    waiting = false;
    controller = new AbortController();
    const request = controller;
    const limit = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => request.abort(), TIMEOUT_MS);
    };
    limit();
    let delay = 10 * 60000;
    try {
      const next = await refresh(previous, request.signal, limit);
      failures = 0;
      if (!stopped && !request.signal.aborted && next) {
        cache.checkedAt = Date.now();
        delay = Math.max(1000, due(next.forecast, cache.checkedAt) - cache.checkedAt);
        if (previous !== next) {
          previous = next;
          cache.bundle = next;
          setBundle(next);
          // A failed write is not a failed request: this run is already on the screen.
          await storage.setItem(key, JSON.stringify(next)).catch(() => {});
        }
      }
    } catch {
      // A missing forecast never interrupts the timetable.
      waiting = true;
      delay = RETRY_MS[failures++] ?? delay;
    }
    clearTimeout(timeout);
    if (!stopped) timer = setTimeout(() => { void update(); }, delay);
  }
  async function start() {
    // A previous disk write can have failed. Keep the newer in-memory run
    // across foreground changes, including its ETag for revalidation.
    if (!previous || !validWindow(previous.forecast, Date.now())) {
      cache.checkedAt = undefined;
      previous = undefined;
      // Two megabytes of a format this build cannot read.
      void storage.removeItem(retired).catch(() => {});
      try {
        const raw = await storage.getItem(key);
        if (raw && !stopped) {
          const cached = JSON.parse(raw);
          if (validBundle(cached, Date.now())) {
            previous = cached;
            cache.bundle = cached;
            setBundle(cached);
          }
        }
      } catch { /* Ignore damaged cache. */ }
      if (stopped) return;
    }
    const now = Date.now();
    const checked = cache.checkedAt;
    // A quick lock/unlock can reuse a successful check (including a 304).
    // Anchor the pending refresh to that check so resumes never extend it.
    const quick = checked != null && checked <= now && now - checked < QUICK_RETURN_MS;
    if (previous && (quick || (!fresh && now < previous.forecast.created + REUSE_MS))) {
      timer = setTimeout(() => { void update(); }, due(previous.forecast, checked) - now);
      return;
    }
    void update();
  }
  void start();
  // Android reports the same state again whenever the signal changes. Only a return counts.
  let reachable: boolean | undefined;
  const network = addNetworkStateListener(({ isInternetReachable }) => {
    const returned = isInternetReachable && !reachable;
    reachable = isInternetReachable;
    if (!returned || !waiting) return;
    clearTimeout(timer);
    failures = 0;
    void update();
  });
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(timeout);
    controller?.abort();
    network.remove();
  };
}

function useBundle(enabled: boolean, active: boolean, fresh: boolean) {
  const clockRevision = useDeviceClockRevision();
  const latest = useRef<ForecastCache>({});
  const [bundle, setBundle] = useState<Bundle>();
  useEffect(() => {
    if (!enabled || !active) return;
    return subscribeToForecast(latest.current, fresh, setBundle);
  }, [enabled, active, fresh, clockRevision]);
  useEffect(() => {
    if (!bundle) return;
    const now = Date.now();
    const remaining = validWindow(bundle.forecast, now) ? forecastExpiry(bundle.forecast) - now : 0;
    const timeout = setTimeout(() => {
      if (latest.current.bundle === bundle) latest.current.bundle = undefined;
      setBundle(current => current === bundle ? undefined : current);
    }, remaining);
    return () => clearTimeout(timeout);
  }, [bundle, active, clockRevision]);
  return enabled ? bundle : undefined;
}

// The map and the Väder screen are two routes that are mounted at once. Each asking for the
// national file on its own would fetch, parse and store two megabytes twice, so under a
// provider they share one subscription, which runs while any of them wants it.
//
// ⚠️ WITHOUT A PROVIDER EACH CALLER KEEPS ITS OWN. That is not only for tests: a screen
// opened with nothing above it still gets a forecast.
type Shared = { bundle?: Bundle; want: (active: boolean, fresh: boolean) => () => void };
const SharedForecast = createContext<Shared | null>(null);

export function WeatherProvider({ children }: { children: ReactNode }) {
  const [wanted, setWanted] = useState({ enabled: 0, active: 0, fresh: 0 });
  const bundle = useBundle(wanted.enabled > 0, wanted.active > 0, wanted.fresh > 0);
  const want = useCallback((active: boolean, fresh: boolean) => {
    const step = (by: number) => setWanted(w => ({
      enabled: w.enabled + by, active: w.active + (active ? by : 0), fresh: w.fresh + (active && fresh ? by : 0),
    }));
    step(1);
    return () => step(-1);
  }, []);
  const value = useMemo(() => ({ bundle, want }), [bundle, want]);
  return createElement(SharedForecast, { value }, children);
}

/**
 * The forecast for one place, or nothing while there is none.
 *
 * `fresh` asks the server whenever the caller becomes active. Without it a run up to three
 * hours old is used as it is, which is enough for a temperature on the map.
 */
export function useWeather(enabled: boolean, active: boolean, { latitude, longitude }: LatLng, fresh = false) {
  const shared = useContext(SharedForecast);
  const want = shared?.want;
  useEffect(() => (enabled && want ? want(active, fresh) : undefined), [enabled, active, fresh, want]);
  const own = useBundle(enabled && !shared, active, fresh);
  const bundle = shared ? shared.bundle : own;
  return useMemo(() => enabled && bundle ? localForecast(bundle, {latitude, longitude}) : undefined,
    [enabled, bundle, latitude, longitude]);
}
