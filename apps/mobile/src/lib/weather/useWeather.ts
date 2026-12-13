import { useEffect, useMemo, useRef, useState } from 'react';
import { useDeviceClockRevision } from '@/lib/device-zone';
import { storage } from '@/lib/storage';
import type { LatLng } from '@/lib/prayer-times';
import { type Bundle, forecastExpiry, HOUR, localForecast, validBundle, validSnapshot, validWindow } from './forecast';

const endpoint = 'https://islam.se/api/weather/v1/';
const key = 'weather:sweden:v1';

// No place, clock or prayer data crosses this boundary.
export async function refresh(previous: Bundle | undefined, signal: AbortSignal): Promise<Bundle | undefined> {
  const response = await fetch(endpoint + 'sweden', {
    signal, headers: previous?.etag ? { 'If-None-Match': previous.etag } : {},
  });
  if (response.status === 304) {
    return previous && validWindow(previous.forecast, Date.now()) ? previous : undefined;
  }
  if (!response.ok) return;
  const forecast = await response.json();
  const now = Date.now();
  if (!validSnapshot(forecast, now) || (previous && validWindow(previous.forecast, now)
    && forecast.created < previous.forecast.created)) return;
  let grid = previous && previous.forecast.id === forecast.id ? previous.grid : undefined;
  if (!grid) {
    const geometry = await fetch(endpoint + 'grid-' + forecast.id, { signal });
    if (!geometry.ok) return;
    grid = await geometry.json();
  }
  const next = { forecast, grid: grid!, etag: response.headers.get('etag') ?? '' };
  return validBundle(next, Date.now()) ? next : undefined;
}

function subscribeToForecast(previous: Bundle | undefined, setBundle: (value: Bundle) => void) {
  let stopped = false;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let timeout: ReturnType<typeof setTimeout>;
  async function update() {
    controller = new AbortController();
    const request = controller;
    timeout = setTimeout(() => request.abort(), 30000);
    let delay = 10 * 60000;
    try {
      const next = await refresh(previous, request.signal);
      if (!stopped && !request.signal.aborted && next) {
        delay = Math.min(HOUR, Math.max(1000, forecastExpiry(next.forecast) - Date.now()));
        if (previous !== next) {
          previous = next;
          setBundle(next);
          await storage.setItem(key, JSON.stringify(next));
        }
      }
    } catch {
      // A missing forecast never interrupts the timetable.
    }
    clearTimeout(timeout);
    if (!stopped) timer = setTimeout(() => { void update(); }, delay);
  }
  async function start() {
    // A previous disk write can have failed. Keep the newer in-memory run
    // across foreground changes, including its ETag for revalidation.
    if (previous && validWindow(previous.forecast, Date.now())) return update();
    previous = undefined;
    try {
      const raw = await storage.getItem(key);
      if (raw && !stopped) {
        const cached = JSON.parse(raw);
        if (validBundle(cached, Date.now())) {
          previous = cached;
          setBundle(cached);
        }
      }
    } catch { /* Ignore damaged cache. */ }
    if (!stopped) void update();
  }
  void start();
  return () => { stopped = true; clearTimeout(timer); clearTimeout(timeout); controller?.abort(); };
}

export function useWeather(enabled: boolean, active: boolean, { latitude, longitude }: LatLng) {
  const clockRevision = useDeviceClockRevision();
  const latest = useRef<Bundle | undefined>(undefined);
  const [bundle, setBundle] = useState<Bundle>();
  useEffect(() => {
    if (!enabled || !active) return;
    return subscribeToForecast(latest.current, next => {
      latest.current = next;
      setBundle(next);
    });
  }, [enabled, active, clockRevision]);
  useEffect(() => {
    if (!bundle) return;
    const now = Date.now();
    const remaining = validWindow(bundle.forecast, now) ? forecastExpiry(bundle.forecast) - now : 0;
    const timeout = setTimeout(() => {
      if (latest.current === bundle) latest.current = undefined;
      setBundle(current => current === bundle ? undefined : current);
    }, remaining);
    return () => clearTimeout(timeout);
  }, [bundle, active, clockRevision]);
  return useMemo(() => enabled && bundle ? localForecast(bundle, {latitude, longitude}) : undefined,
    [enabled, bundle, latitude, longitude]);
}
