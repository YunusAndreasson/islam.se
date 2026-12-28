// The last GPS fix, kept on disk.
//
// Its first job is the visible one: seed the map with a coordinate on launch so prayer
// times are on screen before a new fix lands (or at all, offline). Its second job is the
// reason it lives out here rather than inside LocationProvider — the background refresh
// (lib/notification-refresh) runs with no React, no provider and no chance to ask the OS
// for a position, so this cache is the only coordinate it has. One key, read by both.
//
// Written fire-and-forget: a fix that fails to persist costs the next launch a moment of
// the Stockholm fallback, which is exactly what the app shows before any fix anyway.
import { AppState } from 'react-native';

import { isValidLatLng } from '@/lib/coordinates';
import type { LatLng } from '@/lib/prayer-times';
import { storage } from '@/lib/storage';

const GPS_CACHE_KEY = 'lastGpsCoords:v1';
const FALLBACK_CHOICE = JSON.stringify('first-run-default');

// A dismissed candidate and an ordinary cache miss have different semantics.
// A later explicitly accepted GPS fix replaces the choice in the same record.
export function keepGpsFallback() {
  return storage.setItem(GPS_CACHE_KEY, FALLBACK_CHOICE);
}

export async function allowsAutomaticGps() {
  return await storage.getItem(GPS_CACHE_KEY) !== FALLBACK_CHOICE;
}

/**
 * `null` when there is no fix. `undefined` when one was saved but is damaged: the app goes on
 * without it, while background work keeps the schedule it has instead of moving the reader to
 * the default place. Throws only when storage cannot be read, which is worth another try.
 */
export async function readStoredFix(): Promise<LatLng | null | undefined> {
  const raw = await storage.getItem(GPS_CACHE_KEY);
  if (raw === null || raw === FALLBACK_CHOICE) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isValidLatLng(parsed)) return parsed;
  } catch {
    // Not even JSON.
  }
  // The open app shows the place it falls back to, and from then on background work may use it.
  if (AppState.currentState !== 'background') await storage.removeItem(GPS_CACHE_KEY).catch(() => undefined);
  return undefined;
}

/** The UI can still show the default while waiting for a fresh fix. */
export async function readCachedFix(): Promise<LatLng | null> {
  return await readStoredFix().catch(() => null) ?? null;
}

/** Remember a fix for the next launch and for the background refresh. Never throws. */
export function writeCachedFix(coords: LatLng): void {
  void storage.setItem(GPS_CACHE_KEY, JSON.stringify(coords)).catch(() => undefined);
}
