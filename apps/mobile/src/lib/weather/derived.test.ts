import { describe, expect, it } from '@jest/globals';

import { hilalWatch } from '@/lib/moon/hilal-watch';
import { hexToLab, labToHex, mixLab } from '@/theme/oklab';
import { startOfZoneDay } from '@/lib/zone-time';

import { dhikrFor } from './adhkar';
import { compassPoint, feelsLike, range, spokenWind } from './derive';
import { HOUR, type Forecast, type Weather } from './forecast';
import { hilalSky } from './hilal-sky';
import { occasion } from './occasions';
import { across, skyAt, skyBand, sunAt } from './sky-model';
import { ahead, between, walk } from './summary';

const stockholm = { latitude: 59.33, longitude: 18.07 };
const noon = Date.UTC(2026, 10, 3, 11);
const dry = (over: Partial<Weather> = {}): Weather => ({ icon: 'cloudy', condition: 'Mulet', code: 6, temperature: 4, wind: 3, gust: 6, ...over });
const rain = (over: Partial<Weather> = {}): Weather => ({ icon: 'rain', condition: 'Regn', code: 19, temperature: 4, wind: 3, gust: 6, amount: 1, ...over });
/** A forecast whose weather at each hour after `noon` comes from `by(hour)`. */
function hourly(by: (hour: number) => Weather | undefined): NonNullable<Forecast> {
  const at = (time: number) => by(Math.max(0, Math.ceil((time - noon) / HOUR)));
  return { at, journey: at, days: [], created: noon, start: noon };
}

describe('feels like', () => {
  it('follows SMHI’s table in cold wind', () => {
    expect(feelsLike({ temperature: -10, wind: 10 })).toBe(-20);
    expect(feelsLike({ temperature: 0, wind: 6 })).toBe(-5);
  });
  it('says nothing in still or mild air, or when it would repeat the thermometer', () => {
    expect(feelsLike({ temperature: -10, wind: 1 })).toBeUndefined();
    expect(feelsLike({ temperature: 15, wind: 12 })).toBeUndefined();
    expect(feelsLike({ temperature: 9, wind: 2 })).toBeUndefined();
    expect(feelsLike({ temperature: -3 })).toBeUndefined();
  });
});

it('names the wind by where it comes from, east as O', () => {
  expect([0, 45, 90, 135, 180, 225, 270, 315, 337.5, 350].map(compassPoint))
    .toEqual(['N', 'NO', 'O', 'SO', 'S', 'SV', 'V', 'NV', 'N', 'N']);
  expect(spokenWind(225)).toBe('sydvästlig vind');
});

it('finds the low and high of the hours it has', () => {
  const f = hourly(h => (h > 5 ? undefined : dry({ temperature: [4, 6, 9, 7, 2, -1][h]! })));
  expect(range(f, noon, noon + 24 * HOUR)).toEqual({ low: -1, high: 9 });
  expect(range(hourly(() => undefined), noon, noon + HOUR)).toBeUndefined();
});

describe('what changes next', () => {
  it('names when rain starts by the hour it begins, not the hour it is labelled with', () => {
    expect(ahead(hourly(h => (h >= 5 ? rain() : dry())), noon)).toBe('Regn från 16:00');
    expect(ahead(hourly(h => (h >= 3 ? rain({ code: 26, condition: 'Snöfall' }) : dry())), noon)).toBe('Snöfall från 14:00');
  });
  it('names when it stops, and does not call one dry hour in a shower the end', () => {
    expect(ahead(hourly(h => (h <= 3 ? rain() : dry())), noon)).toBe('Uppehåll från 15:00');
    expect(ahead(hourly(h => (h === 2 || h > 5 ? dry() : rain())), noon)).toBe('Uppehåll från 17:00');
    expect(ahead(hourly(() => rain()), noon)).toBe('Håller i sig de närmaste timmarna');
  });
  it('falls back to gusts, then to a real change in temperature, then to silence', () => {
    expect(ahead(hourly(h => dry({ gust: h === 3 ? 17 : 6 })), noon)).toBe('Vindbyar upp till 17\u00a0m/s vid 15:00');
    // A gale that is simply still blowing is the readings' to state, not this line's again.
    expect(ahead(hourly(() => dry({ gust: 22 })), noon)).toBeUndefined();
    expect(ahead(hourly(h => dry({ gust: h <= 4 && h !== 2 ? 22 : 8 })), noon)).toBe('Vinden mojnar från 16:00');
    expect(ahead(hourly(h => dry({ temperature: h === 9 ? -6 : 4 - Math.min(h, 3) })), noon)).toBe('Ner mot −6° vid 21:00');
    expect(ahead(hourly(h => dry({ temperature: h === 2 ? 9 : 4 })), noon)).toBe('Upp mot 9° vid 14:00');
    expect(ahead(hourly(h => dry({ temperature: 4 + (h % 2) })), noon)).toBeUndefined();
    expect(ahead(hourly(() => undefined), noon)).toBeUndefined();
  });
});

describe('the walk to a prayer', () => {
  const prayer = noon + 2.25 * HOUR; // leaves in hour 2, arrives in hour 3
  it('says whether the half hour is dry at both ends', () => {
    expect(walk(hourly(() => dry()), prayer)).toBe('Uppehåll hela vägen');
    expect(walk(hourly(() => rain()), prayer)).toBe('Regn hela vägen');
    expect(walk(hourly(h => (h === 2 ? rain() : dry())), prayer)).toBe('Regn på vägen, uppehåll vid bönen');
    expect(walk(hourly(h => (h === 3 ? rain({ code: 21, condition: 'Åska' }) : dry())), prayer)).toBe('Åska lagom till bönen');
    expect(walk(hourly(h => dry({ gust: h === 2 ? 16 : 4 })), prayer)).toBe('Uppehåll, men byar upp till 16\u00a0m/s');
  });
  it('only counts the part still ahead, and has nothing to say about a prayer that has passed', () => {
    const f = hourly(h => (h === 2 ? rain() : dry()));
    expect(walk(f, prayer, noon + 2 * HOUR + 1)).toBe('Uppehåll hela vägen');
    expect(walk(f, prayer, prayer + 1)).toBeUndefined();
  });
});

it('reports rain that comes and goes between two dry prayers, and nothing otherwise', () => {
  const f = hourly(h => (h === 3 || h === 4 ? rain() : dry()));
  expect(between(f, noon + 0.5 * HOUR, noon + 6.5 * HOUR)).toBe('Regn 14:00–16:00');
  expect(between(f, noon + 0.5 * HOUR, noon + 2.5 * HOUR)).toBeUndefined();
  // Already raining at either prayer: that row says so itself.
  expect(between(f, noon + 0.5 * HOUR, noon + 3.5 * HOUR)).toBeUndefined();
});

it('names thunder between two prayers however hard it rains before or after', () => {
  const thunder = rain({ code: 21, condition: 'Åska', amount: 1.2 });
  const storm = (hour: number) => hourly(h => (h === hour ? thunder : h === 3 || h === 4 ? rain({ amount: 2.5 }) : dry()));
  expect(between(storm(3), noon + 0.5 * HOUR, noon + 6.5 * HOUR)).toBe('Åska 14:00–16:00');
  expect(between(storm(4), noon + 0.5 * HOUR, noon + 6.5 * HOUR)).toBe('Åska 14:00–16:00');
});

describe('occasions', () => {
  const day = (y: number, m: number, d: number) => startOfZoneDay(Date.UTC(y, m - 1, d, 12));
  it('marks Friday, and lets ʿĪd outrank it', () => {
    expect(occasion(day(2026, 11, 6), 0)).toEqual({ kind: 'jumuah', label: 'Jumuʿah' });
    expect(occasion(day(2026, 11, 5), 0)).toBeUndefined();
    // 1 Shawwāl 1447 in the arithmetic calendar is Friday 20 March 2026.
    expect(occasion(day(2026, 3, 20), 0)).toEqual({ kind: 'eid', label: 'ʿId al-fiṭr' });
    // The reader's own correction moves it with the Moon sheet.
    expect(occasion(day(2026, 3, 19), 1)).toEqual({ kind: 'eid', label: 'ʿId al-fiṭr' });
    expect(occasion(day(2026, 3, 20), 1)).toEqual({ kind: 'jumuah', label: 'Jumuʿah' });
  });
  it('leaves month-wide marks off, so a week in Ramaḍān is not seven identical rows', () => {
    // 3 Ramaḍān 1447.
    expect(occasion(day(2026, 2, 21), 0)).toBeUndefined();
  });
});

describe('the sky over a crescent evening', () => {
  // 29 Shaʿbān 1447: the evening before Ramaḍān.
  const dayStart = startOfZoneDay(Date.UTC(2026, 1, 17, 12));
  const watch = hilalWatch(stockholm, dayStart, 0);
  it('finds the same evening the Moon screen names', () => {
    expect(watch?.when).toBe('coming');
    expect(watch?.evening.kind).toBe('evaluated');
  });
  it('describes the cloud at the best time and never the sighting', () => {
    if (watch?.evening.kind !== 'evaluated') throw new Error('expected an evaluated evening');
    const best = watch.evening.bestTime.getTime();
    const sky = (cloud: number, over: Partial<Weather> = {}) =>
      hilalSky({ ...hourly(() => dry({ cloud, code: 3, ...over })) }, watch, best - HOUR)?.sky;
    expect([0, 2, 3, 5, 6, 8].map(n => sky(n))).toEqual(
      ['klar himmel', 'klar himmel', 'växlande moln', 'växlande moln', 'mulet', 'mulet']);
    expect(sky(8, { code: 7, condition: 'Dimma' })).toBe('dimma');
    expect(hilalSky(hourly(() => dry({ cloud: 0 })), watch, best + 1)).toBeUndefined();
    expect(hilalSky(hourly(() => dry()), watch, best - HOUR)).toBeUndefined();
    expect(hilalSky(undefined, watch, best - HOUR)).toBeUndefined();
    expect(hilalSky(hourly(() => dry({ cloud: 0 })), null, best - HOUR)).toBeUndefined();
  });
  it('is not asked in the middle of a month', () => {
    expect(hilalWatch(stockholm, startOfZoneDay(Date.UTC(2026, 1, 3, 12)), 0)).toBeNull();
  });
});

describe('adhkār', () => {
  it('gives one text for the weather present, thunder before wind before rain', () => {
    expect(dhikrFor(rain())?.key).toBe('rain');
    expect(dhikrFor(rain({ gust: 14 }))?.key).toBe('wind');
    expect(dhikrFor(dry({ wind: 10 }))?.key).toBe('wind');
    expect(dhikrFor(rain({ code: 11, gust: 20 }))?.key).toBe('thunder');
    expect(dhikrFor(dry())).toBeUndefined();
    expect(dhikrFor(undefined)).toBeUndefined();
  });
  it('does not lend the rain’s words to snow, or the Prophet’s name to a companion’s', () => {
    expect(dhikrFor(rain({ code: 26 }))).toBeUndefined();
    expect(dhikrFor(rain({ code: 21 }))?.attribution).toContain('ʿAbdullāh ibn az-Zubayr');
    expect(dhikrFor(rain())?.attribution).toContain('Profeten ﷺ');
  });
});

describe('sky model', () => {
  it('round-trips colours through OKLab', () => {
    for (const hex of ['#347bc1', '#ffa477', '#101932', '#ffffff', '#000000']) expect(labToHex(hexToLab(hex))).toBe(hex);
    expect(labToHex(mixLab(hexToLab('#000000'), hexToLab('#ffffff'), 0.5))).toBe('#636363');
  });
  it('reaches full night exactly at the method’s own twilight angle', () => {
    const night = skyAt({ altitude: -30, hourAngle: 100 });
    expect(skyAt({ altitude: -18, hourAngle: 100 })).toEqual(night);
    expect(skyAt({ altitude: -17, hourAngle: 100 }).zenith).not.toBe(night.zenith);
    // A 15° method has night two degrees sooner.
    expect(skyAt({ altitude: -15, hourAngle: 100, ishaAngle: 15 }).zenith).toBe(night.zenith);
    expect(skyAt({ altitude: -15, hourAngle: -100, ishaAngle: 15 }).zenith).not.toBe(night.zenith);
  });
  it('is warmer in the evening than in the morning at the same height', () => {
    const red = (hex: string) => parseInt(hex.slice(1, 3), 16) - parseInt(hex.slice(5, 7), 16);
    expect(red(skyAt({ altitude: -3, hourAngle: 90 }).horizon)).toBeGreaterThan(red(skyAt({ altitude: -3, hourAngle: -90 }).horizon));
  });
  it('greys with cloud, lets a covered-sky symbol overrule thin oktas, and hides the stars', () => {
    const open = skyAt({ altitude: 30, hourAngle: 0, cloud: 0 });
    expect(open.cover).toBe(0);
    expect(skyAt({ altitude: 30, hourAngle: 0, cloud: 8 }).cover).toBeCloseTo(0.9);
    expect(skyAt({ altitude: 30, hourAngle: 0, cloud: 1, code: 19 }).cover).toBe(1);
    expect(skyAt({ altitude: -20, hourAngle: 150, cloud: 0 }).stars).toBe(1);
    expect(skyAt({ altitude: -20, hourAngle: 150, code: 6 }).stars).toBe(0);
    expect(skyAt({ altitude: -4, hourAngle: 150, cloud: 0 }).stars).toBe(0);
    expect(skyBand({ altitude: 30, hourAngle: 0 })).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('puts the Sun in the south at noon, east in the morning, west at night', () => {
    const at = (h: number) => sunAt(stockholm.latitude, stockholm.longitude, Date.UTC(2026, 5, 21, h));
    expect(at(11).azimuth).toBeGreaterThan(170);
    expect(at(11).azimuth).toBeLessThan(195);
    expect(at(11).altitude).toBeGreaterThan(50);
    expect(at(5).azimuth).toBeLessThan(110);
    expect(at(17).azimuth).toBeGreaterThan(270);
    expect(across(180)).toBe(0.5);
    expect(across(40)).toBe(0.08);
    expect(across(330)).toBe(0.92);
  });
});
