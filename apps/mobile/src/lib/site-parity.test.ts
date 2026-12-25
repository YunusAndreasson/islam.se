// The app and islam.se answer the same question, »när är nästa bön?«, and did so differently until
// 2026-12-25: another method, another Hijri calendar, another ʿAṣr in the far north. A reader who
// checks one against the other trusts neither. These run the site's own code beside the app's.
import { expect, it } from '@jest/globals';

import { computePrayerTimes, PRAYER_ORDER } from './prayer-times';
import { DEFAULT_SETTINGS } from './settings/types';

interface Site {
  computePrayerTimes: (coords: object, date: Date, settings: object) => Record<string, Date>;
  dateForStockholmDay: (year: number, month: number, day: number) => Date;
}
// Required, not imported: the site's sources answer to its own TypeScript project.
/* eslint-disable @typescript-eslint/no-require-imports */
const site: Site = require('../../../web/src/lib/bonetider/prayer-times');
const siteDefaults: Record<string, unknown> =
  require('../../../web/src/lib/bonetider/settings').DEFAULT_SETTINGS;
/* eslint-enable @typescript-eslint/no-require-imports */

const PLACES = [
  { name: 'Malmö', latitude: 55.605, longitude: 13.0038 },
  { name: 'Göteborg', latitude: 57.7089, longitude: 11.9746 },
  { name: 'Stockholm', latitude: 59.3293, longitude: 18.0686 },
  { name: 'Umeå', latitude: 63.8258, longitude: 20.263 },
  { name: 'Luleå', latitude: 65.5842, longitude: 22.1547 },
  { name: 'Kiruna', latitude: 67.8557, longitude: 20.2251 },
];

it('starts from the same calculation', () => {
  for (const key of ['calculationMethod', 'madhab', 'highLatitudeRule', 'polarCircleResolution', 'shafaq', 'rounding', 'adjustments'] as const)
    expect([key, siteDefaults[key]]).toEqual([key, DEFAULT_SETTINGS[key]]);
});

it.each(PLACES)('gives the same six times in $name, every day of 2027', (place) => {
  const differs: string[] = [];
  for (let day = 1; day <= 365; day++) {
    const app = computePrayerTimes(place, new Date(2027, 0, day, 12), DEFAULT_SETTINGS);
    const web = site.computePrayerTimes(place, site.dateForStockholmDay(2027, 0, day), siteDefaults);
    for (const key of PRAYER_ORDER)
      // As text, so that a slot neither of them can place (null) counts as the same answer.
      if (app[key].toJSON() !== web[key]?.toJSON())
        differs.push(`day ${day} ${key}: app ${app[key].toJSON()}, site ${web[key]?.toJSON()}`);
  }
  expect(differs).toEqual([]);
});
