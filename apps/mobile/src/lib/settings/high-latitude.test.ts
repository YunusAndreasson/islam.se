import { describe, expect, it } from '@jest/globals';

import { computePrayerTimes } from '@/lib/prayer-times';
import { autoRule, ruleDecides } from './high-latitude';
import { DEFAULT_SETTINGS, type PrayerSettings } from './types';

const MALMO = { latitude: 55.605, longitude: 13.0038 };
const GOTEBORG = { latitude: 57.7089, longitude: 11.9746 };
const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
const UMEA = { latitude: 63.8258, longitude: 20.263 };
const KIRUNA = { latitude: 67.8558, longitude: 20.2253 };
const ISTANBUL = { latitude: 41.0082, longitude: 28.9784 };

const WINTER = new Date(2026, 11, 23, 12);
const SUMMER = new Date(2027, 5, 15, 12);
const settings = (patch: Partial<PrayerSettings> = {}): PrayerSettings => ({ ...DEFAULT_SETTINGS, ...patch });

describe('ruleDecides', () => {
  it.each([
    ['Malmö', MALMO, { fajr: false, isha: false }],
    ['Göteborg', GOTEBORG, { fajr: true, isha: false }],
    ['Umeå', UMEA, { fajr: true, isha: true }],
    ['Istanbul', ISTANBUL, { fajr: false, isha: false }],
  ])('names what the rule decides in %s at midwinter', (_, place, expected) => {
    expect(ruleDecides(place, WINTER, settings())).toEqual(expected);
  });

  // The claim behind the sentence on Beräkning: where the rule decides, the method does not.
  it('is true exactly where changing the method leaves the time still', () => {
    expect(ruleDecides(STOCKHOLM, SUMMER, settings())).toEqual({ fajr: true, isha: true });
    const fajr = (['Turkey', 'MuslimWorldLeague', 'Egyptian', 'NorthAmerica'] as const).map((calculationMethod) =>
      computePrayerTimes(STOCKHOLM, SUMMER, settings({ calculationMethod })).fajr.getTime());
    expect(new Set(fajr).size).toBe(1);
  });

  it('says nothing for the times that have no angle to set aside', () => {
    // A seasonal rule of its own, for both.
    expect(ruleDecides(UMEA, SUMMER, settings({ calculationMethod: 'MoonsightingCommittee' })))
      .toEqual({ fajr: false, isha: false });
    // Ninety minutes after Maghrib, whatever the latitude.
    expect(ruleDecides(UMEA, WINTER, settings({ calculationMethod: 'UmmAlQura' }))).toMatchObject({ isha: false });
  });

  it('says nothing under Skymningsvinkel, where the angle does count', () => {
    expect(ruleDecides(UMEA, WINTER, settings({ highLatitudeRule: 'twilightAngle' })))
      .toEqual({ fajr: false, isha: false });
  });

  it('follows a rule the reader chose, not only the automatic one', () => {
    expect(ruleDecides(STOCKHOLM, SUMMER, settings({ highLatitudeRule: 'middleOfTheNight' })))
      .toEqual({ fajr: true, isha: true });
  });

  it('claims no time that the app does not show', () => {
    expect(ruleDecides(KIRUNA, SUMMER, settings({ polarCircleResolution: 'unresolved' })))
      .toEqual({ fajr: false, isha: false });
    expect(ruleDecides({ latitude: Number.NaN, longitude: 18 }, WINTER, settings()))
      .toEqual({ fajr: false, isha: false });
  });
});

it('resolves the automatic rule by latitude', () => {
  expect(autoRule(MALMO)).toBe('seventhOfTheNight');
  expect(autoRule(ISTANBUL)).toBe('middleOfTheNight');
});
