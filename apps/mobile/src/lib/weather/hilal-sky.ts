// The sky over a crescent evening. The Moon screen says whether the new moon CAN be seen
// from here; whether it will be depends on cloud, which is the one thing a forecast knows.
import type { HilalWatch } from '@/lib/moon/hilal-watch';
import { severity, type Forecast } from './forecast';

export type HilalSky = {
  /** Best time to look, epoch ms. */
  at: number;
  /** What the forecast says is overhead then. Lower case: it continues a sentence. */
  sky: string;
};

/**
 * The cloud forecast for the best time on a crescent evening still ahead, or nothing.
 *
 * ⚠️ IT DESCRIBES THE CLOUD, NEVER THE SIGHTING. Total cloud cover over a ten-kilometre
 * cell says nothing certain about a thin crescent five degrees above the western horizon —
 * a single bank there hides it under a "klart" sky, and a gap shows it under a "molnigt"
 * one. So the words are a forecast of the sky and stop there.
 */
export function hilalSky(forecast: Forecast, watch: HilalWatch | null, now: number): HilalSky | undefined {
  if (!forecast || !watch || watch.evening.kind !== 'evaluated') return;
  // An evening nobody can see a crescent on needs no weather.
  if (watch.evening.verdict.band === 'invisible') return;
  const at = watch.evening.bestTime.getTime();
  if (at <= now) return;
  const weather = forecast.at(at);
  if (!weather || weather.cloud === undefined) return;
  const sky = severity(weather) >= 1 ? weather.condition.toLowerCase()
    : weather.cloud <= 2 ? 'klar himmel' : weather.cloud <= 5 ? 'växlande moln' : 'mulet';
  return { at, sky };
}
