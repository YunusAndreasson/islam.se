// What a tap on a prayer line answers: where on the line the prayer begins at the map's
// instant, and what that line means for the reader's own town. Everything is passed in, the
// clock included, so every sentence can be read in the test beside this file.
import type { LonLat } from '@/lib/coordinates';
import { UNNAMED_PLACE } from '@/lib/location/resolve';
import { placeInSentence, prayerCountdown } from '@/lib/prayer-summary';
import { formatTime, PRAYER_LABELS, type PrayerKey } from '@/lib/prayer-times';

export interface LineAnswerInput {
  /** The prayer whose line was tapped. */
  prayer: PrayerKey;
  /** The instant the map shows (ms). */
  at: number;
  /** Whether that instant is now. In a preview nothing is »nu«, »om« or »sedan«. */
  live: boolean;
  /** Whether the dock already shows this very event, so its time must not be repeated. */
  isDockPrayer: boolean;
  /** The town nearest the tapped point of the line, titled like the reader's own. */
  near: { name: string; km: number } | null;
  reader: {
    /** The chosen town; null when the times follow the device's position. */
    name: string | null;
    /** The same prayer for the reader (see timeNearest). Null or invalid: there is none. */
    time: Date | null;
    /** Whether the line passes the reader at that time. Far north a time can lack a line. */
    reached: boolean;
    /** From the reader to the line as it is drawn now. */
    km: number;
  };
}

const NBSP = '\u00a0';
/** A line covers this in about two minutes. Farther off, »vid« would name the wrong town. */
const NEAR_KM = 25;
const HALF_DAY_MS = 43_200_000;

/** Tens above 100 km: the line moves some 14 km a minute, so the last digit would be noise. */
function distance(km: number): string {
  if (km < 1) return `mindre än 1${NBSP}km`;
  const rounded = km > 100 ? Math.round(km / 10) * 10 : Math.round(km);
  return `${rounded.toLocaleString('sv-SE')}${NBSP}km`;
}

/** The dock's own wording and rounding, on either side of the instant. */
function fromNow(ms: number): string {
  const ahead = prayerCountdown(Math.abs(ms)).text.replace(/(\d) /g, `$1${NBSP}`);
  return ms > 0 ? ahead : `${ahead.replace(/^om /, 'för ')} sedan`;
}

export function lineAnswer({ prayer, at, live, isDockPrayer, near, reader }: LineAnswerInput): string {
  const { time, km } = reader;
  // Shurūq is the end of Fajr's time, not a prayer that begins.
  const begins = prayer === 'sunrise' ? 'Solen går upp' : `${PRAYER_LABELS[prayer]} börjar`;
  const began = prayer === 'sunrise' ? 'Solen gick upp' : `${PRAYER_LABELS[prayer]} började`;
  const when = live ? 'nu' : `kl.${NBSP}${formatTime(new Date(at))}`;
  const town = near && near.km <= NEAR_KM ? near.name : null;
  const opening = `${begins} ${when} ${town ? `vid ${town}` : 'längs linjen'}`;
  if (!time || !Number.isFinite(time.getTime())) return `${opening}.`;

  const place = reader.name ?? 'din plats';
  const inPlace = placeInSentence(reader.name ?? UNNAMED_PLACE).at;
  const ownTown = town !== null && town === reader.name;
  const ahead = time.getTime() - at;

  // The line is at the reader: one sentence holds both places, and no time is left to give.
  if (Math.floor(time.getTime() / 60_000) === Math.floor(at / 60_000)) {
    return town && !ownTown ? `${opening} och ${inPlace}.` : `${begins} ${when} ${inPlace}.`;
  }
  if (isDockPrayer) {
    // Not »vid« the reader's own town: by the dock it is minutes from beginning there, or has begun.
    if (ownTown) return `${begins} ${when} längs linjen, ${distance(km)} från ${place}.`;
    return `${opening}. Linjen är ${live ? '' : 'då '}${distance(km)} från ${place}.`;
  }
  const clock = formatTime(time);
  if (ownTown) {
    if (!live) return `${begins} kl.${NBSP}${clock} ${inPlace}.`;
    return `${ahead > 0 ? begins : began} ${inPlace} ${fromNow(ahead)}, ${clock}.`;
  }
  if (!reader.reached) return `${opening}. ${inPlace[0]!.toUpperCase()}${inPlace.slice(1)}: ${clock}.`;
  return `${opening}. Linjen ${ahead > 0 ? 'når' : 'passerade'} ${place} ${live ? `${fromNow(ahead)}, ` : ''}${clock}.`;
}

/**
 * The reader's time for the line on the map: the occurrence nearest its instant, out of the
 * same prayer in yesterday's, today's and tomorrow's timetables. The line is drawn the same
 * way (see nearestOccurrence in solar/field). At 00:30 in June the ʿIshāʾ line belongs to
 * yesterday's timetable, and today's would answer »om 23 tim«.
 */
export function timeNearest(times: readonly Date[], at: number): Date | null {
  let best: Date | null = null;
  let gap = HALF_DAY_MS;
  for (const time of times) {
    // An invalid time gives NaN here, and is never nearer.
    const d = Math.abs(time.getTime() - at);
    if (d < gap) {
      gap = d;
      best = time;
    }
  }
  return best;
}

/**
 * The point of a drawn line nearest a tap. A finger may land 22 px beside the line, some 55 km
 * on the map of all Sweden, and the town under the finger is then not where the prayer begins.
 */
export function pointOnLine(line: readonly Readonly<LonLat>[], tap: Readonly<LonLat>): LonLat {
  // Flat on a local scale, like contourDistanceKm: a degree of longitude is this much shorter.
  const kx = Math.cos((tap[1] * Math.PI) / 180);
  let nearest = Infinity;
  let point: LonLat = [tap[0], tap[1]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const dLon = line[i]![0] - a[0], dLat = line[i]![1] - a[1];
    const dx = dLon * kx, dy = dLat;
    const ax = (tap[0] - a[0]) * kx, ay = tap[1] - a[1];
    const span = dx * dx + dy * dy;
    const t = span === 0 ? 0 : Math.max(0, Math.min(1, (ax * dx + ay * dy) / span));
    const d = Math.hypot(ax - t * dx, ay - t * dy);
    if (d < nearest) {
      nearest = d;
      point = [a[0] + t * dLon, a[1] + t * dLat];
    }
  }
  return point;
}
