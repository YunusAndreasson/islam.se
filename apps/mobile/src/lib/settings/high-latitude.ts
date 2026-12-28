// What the high-latitude rule does to one day's Fajr and ʿIshāʾ, for Beräkning to say.
//
// At Swedish latitudes the method's twilight angle is often reached so late, or so early, that
// the rule for high latitudes takes over: in Stockholm that is every Fajr of the year. A reader
// who then changes the method sees nothing move, and the screen has to be able to say why.
import { Coordinates, HighLatitudeRule, PrayerTimes } from 'adhan';

import { isValidLatLng } from '@/lib/coordinates';
import { buildParams, computePrayerTimes, type LatLng } from '@/lib/prayer-times';
import type { HighLatitudeRuleKey, PrayerSettings } from './types';

/** The rule 'auto' resolves to at this place. */
export function autoRule({ latitude, longitude }: LatLng): Exclude<HighLatitudeRuleKey, 'auto'> {
  return HighLatitudeRule.recommended(new Coordinates(latitude, longitude)) === HighLatitudeRule.SeventhOfTheNight
    ? 'seventhOfTheNight' : 'middleOfTheNight';
}

/**
 * Which of the day's two twilight prayers get their time from the high-latitude rule and not
 * from the method's angle.
 *
 * adhan does not report which branch it took, so it is asked: the rule decides when half a
 * degree on the angle leaves the time still and another rule moves it. The second half is what
 * keeps out the methods with no angle there (Umm al-Qura's ʿIshāʾ is a fixed interval,
 * Moonsighting Committee has a seasonal rule of its own). Times the app does not print, an
 * unresolved polar day, are never claimed.
 */
export function ruleDecides(coords: LatLng, date: Date, settings: PrayerSettings) {
  if (!isValidLatLng(coords)) return { fajr: false, isha: false };
  const c = new Coordinates(coords.latitude, coords.longitude);
  const probe = (nudge: number, highLatitudeRule: HighLatitudeRuleKey) => {
    const params = buildParams({ ...settings, highLatitudeRule }, c);
    params.fajrAngle += nudge;
    params.ishaAngle += nudge;
    return new PrayerTimes(c, date, params);
  };
  const shown = computePrayerTimes(coords, date, settings);
  const nudged = probe(0.5, settings.highLatitudeRule);
  const inForce = settings.highLatitudeRule === 'auto' ? autoRule(coords) : settings.highLatitudeRule;
  const other = probe(0, inForce === 'middleOfTheNight' ? 'seventhOfTheNight' : 'middleOfTheNight');
  const decided = (key: 'fajr' | 'isha') =>
    shown[key].getTime() === nudged[key].getTime() && shown[key].getTime() !== other[key].getTime();
  return { fajr: decided('fajr'), isha: decided('isha') };
}
