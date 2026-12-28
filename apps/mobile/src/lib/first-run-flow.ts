// The first run's order, as data.
//
// Four beats on one map: choose the place, watch the next prayer's line reach it, turn on
// reminders, meet the widget. Each beat has one job and one filled action; the order is the
// order a new reader needs them in. The place comes first because the lesson only means
// something once it is about the reader's own town, and reminders come before the widget
// because a reminder for a known place is the one thing the app can do for someone who never
// opens it again.
//
// Pure on purpose: which beat follows which, and where a resumed run lands, are the rules
// most likely to be broken by a later edit to the screen, so they are testable without it.
import { storage } from './storage';

export const BEATS = ['place', 'line', 'reminders', 'widget'] as const;
export type Beat = (typeof BEATS)[number];

const isBeat = (value: unknown): value is Beat => BEATS.some(beat => beat === value);

export const beatIndex = (beat: Beat): number => BEATS.indexOf(beat);

/** The beat after `beat`, or null when the run is over. */
export function beatAfter(beat: Beat): Beat | null {
  return BEATS[beatIndex(beat) + 1] ?? null;
}

/** The beat before `beat`, or null on the first one (where back belongs to the system). */
export function beatBefore(beat: Beat): Beat | null {
  return BEATS[beatIndex(beat) - 1] ?? null;
}

/**
 * Where a run starts.
 *
 * - No place yet: the place beat, whatever was stored. Every later beat is about a place.
 * - A replay (Inställningar → Visa introduktionen igen): the place beat too. The reader asked
 *   to see the introduction, and it has a first page.
 * - A resumed first run with a place: the beat it was left on, and the lesson if none was
 *   stored (the place was chosen and the app died before the next beat was written).
 */
export function openingBeat(stored: unknown, hasPlace: boolean, replaying: boolean): Beat {
  if (!hasPlace || replaying) return 'place';
  return isBeat(stored) && stored !== 'place' ? stored : 'line';
}

// Kept apart from `introStep:v1` (./intro), whose two values the location provider reads as
// "a manual place was chosen" and "a GPS fix was accepted". This key answers a different
// question: how far the reader had come.
const BEAT_KEY = 'firstRunBeat:v1';

let writes = Promise.resolve();
/** Remember the beat. Best-effort: a lost write costs the reader one beat they have seen. */
export function saveBeat(beat: Beat): void {
  writes = writes.then(() => storage.setItem(BEAT_KEY, beat)).catch(() => undefined);
}

export async function readBeat(): Promise<Beat | null> {
  try {
    await writes;
    const stored = await storage.getItem(BEAT_KEY);
    return isBeat(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function clearBeat(): void {
  writes = writes.then(() => storage.removeItem(BEAT_KEY)).catch(() => undefined);
}
