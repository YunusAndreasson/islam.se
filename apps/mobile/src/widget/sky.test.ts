import { readFileSync } from 'node:fs';

import { expect, it } from '@jest/globals';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { wcagContrast } from '@/test-utils/contrast';
import { currentFill, skies, skyAt, widgetInk } from './sky';
import { buildTimeline } from './timeline';

it('keeps every text colour legible at both ends of all sky gradients', () => {
  for (const sky of skies) {
    for (const scheme of ['light', 'dark'] as const) {
      for (const ink of Object.values(widgetInk[scheme])) {
        for (const stop of sky[scheme].slice(0, 2)) expect(wcagContrast(ink, stop)).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

// White on a light sky measured 1.02 to 1.10:1: the current prayer was marked, and nobody
// could see it, on either platform.
it('marks the current prayer visibly on every sky, with its text still legible', () => {
  const over = (fill: string, ground: string) => {
    const at = (hex: string, i: number) => Number.parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
    const alpha = at(fill, 3) / 255;
    return '#' + [0, 1, 2].map(i => Math.round(at(fill, i) * alpha + at(ground, i) * (1 - alpha))
      .toString(16).padStart(2, '0')).join('');
  };
  for (const scheme of ['light', 'dark'] as const) {
    const { ink } = widgetInk[scheme];
    for (const stop of skies.flatMap(sky => sky[scheme].slice(0, 2))) {
      const ground = over(currentFill[scheme], stop);
      expect(wcagContrast(ground, stop)).toBeGreaterThanOrEqual(1.35);
      expect(wcagContrast(ink, ground)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

it('uses the same colours on iOS and Android', () => {
  const layout = readFileSync('src/widgets/PrayerTimesWidget.tsx', 'utf8');
  const views = readFileSync('modules/prayer-widget/android/src/main/java/se/islam/widget/PrayerWidgetViews.kt', 'utf8');
  const res = 'modules/prayer-widget/android/src/main/res/drawable';
  for (const scheme of ['light', 'dark'] as const) {
    const fill = currentFill[scheme];
    for (const ink of Object.values(widgetInk[scheme])) {
      expect(layout).toContain(`'${ink}'`);
      expect(views).toContain(`rgb("${ink}")`);
    }
    expect(layout).toContain(`'${fill}'`);
    // Android writes the alpha first.
    expect(readFileSync(`${res}/islam_widget_current_${scheme}.xml`, 'utf8')).toContain(`#${fill.slice(7)}${fill.slice(1, 7)}`);
  }
});

// The launcher draws these itself, before any of our code has run.
it('shows today’s design in the Android widget picker, light and dark', () => {
  const res = 'modules/prayer-widget/android/src/main/res';
  const sunset = skies.find(sky => sky.label === 'Solnedgång')!;
  for (const [scheme, folder] of [['light', 'values'], ['dark', 'values-night']] as const) {
    const values = readFileSync(`${res}/${folder}/islam_widget.xml`, 'utf8');
    const color = (name: string) => values.match(new RegExp(`"islam_widget_${name}">([^<]+)<`))?.[1];
    expect([color('ink'), color('muted')]).toEqual([widgetInk[scheme].ink, widgetInk[scheme].muted]);
    expect([color('preview_top'), color('preview_bottom'), color('preview_sun')]).toEqual([...sunset[scheme]]);
    expect(color('preview_glow')).toBe(`#72${sunset[scheme][2].slice(1)}`);
  }
  for (const layout of ['preview', 'loading']) {
    expect(readFileSync(`${res}/layout/islam_widget_${layout}.xml`, 'utf8')).not.toMatch(/"#[0-9a-f]+"/i);
  }
});

it('distinguishes rising and setting light at the same altitude', () => {
  expect(skyAt(0, true).label).toBe('Soluppgång');
  expect(skyAt(0, false).label).toBe('Solnedgång');
  expect(skyAt(-6, true).label).toBe('Gryning');
  expect(skyAt(-6, false).label).toBe('Skymning');
});

it.each([
  ['Malmö', 55.61, 13.00], ['Stockholm', 59.33, 18.07], ['Kiruna', 67.86, 20.23],
] as const)('preserves every schedule entry in %s in summer and winter', (name, latitude, longitude) => {
  for (const month of [5, 11]) {
    const now = Date.UTC(2026, month, 21);
    const coords = { latitude, longitude };
    const full = buildTimeline(coords, DEFAULT_SETTINGS, name, now);
    const required = buildTimeline(coords, DEFAULT_SETTINGS, name, now, false);
    const dates = new Set(full.map(entry => entry.date.getTime()));
    for (const { date } of required) expect(dates.has(date.getTime())).toBe(true);
    expect(JSON.stringify(full).length).toBeLessThan(256 * 1024);
    if (name === 'Kiruna' && month === 5) expect(full.every(entry => entry.props.sky?.label !== 'Natt')).toBe(true);
  }
});
