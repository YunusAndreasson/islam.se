// Run the serialized layouts with only extension globals. This catches accidental
// app-runtime references as well as detail leaking into a simplified presentation.
import { describe, expect, it, jest } from '@jest/globals';

import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { buildPayloadAt } from '@/widget/payload';
import { skyAt } from '@/widget/sky';
import { buildTimeline } from '@/widget/timeline';
import type { PrayerActivityProps } from './PrayerLiveActivity';
import PrayerLiveActivity from './PrayerLiveActivity';
import PrayerTimesWidget from './PrayerTimesWidget';
import PrayerOngoingNotification from './PrayerOngoingNotification';

jest.mock('expo-widgets', () => ({
  createWidget: jest.fn((name: string, layout: unknown) => ({ name, layout })),
  createLiveActivity: jest.fn((name: string, layout: unknown) => ({ name, layout })),
  createCustomNotification: jest.fn((name: string, layout: unknown) => ({ name, layout })),
}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));
jest.mock('@expo/ui/jetpack-compose/modifiers', () => ({}));

const components = ['ProgressView', 'Link', 'Text', 'VStack', 'HStack', 'Spacer', 'Divider', 'ZStack', 'AccessoryWidgetBackground', 'Column',
  'Circle', 'Rectangle', 'RoundedRectangle'];
const modifiers = ['progressViewStyle', 'accessibilityElement', 'accessibilityLabel', 'background', 'cornerRadius', 'frame', 'offset', 'rotationEffect',
  'containerBackground', 'environment', 'font', 'foregroundStyle', 'kerning',
  'lineLimit', 'minimumScaleFactor', 'monospacedDigit', 'multilineTextAlignment', 'padding', 'paddingAll',
  'truncationMode', 'widgetURL'];
type Node = { type: string; props: Record<string, unknown> };
function render(factory: unknown, props: unknown, env: Record<string, unknown>) {
  const layout = (factory as { layout: unknown }).layout;
  expect(typeof layout).toBe('string');
  const jsx = (type: string, config: Record<string, unknown>) => ({ type, props: config ?? {} });
  const names = ['_jsx', '_jsxs', '_jsxDEV', '_Fragment', '_jsxFileName', ...components, ...modifiers];
  const values = [jsx, jsx, jsx, 'Fragment', 'widget', ...components,
    ...modifiers.map(modifier => (...args: unknown[]) => ({ modifier, args }))];
  return new Function(...names, `return (${layout as string});`)(...values)(props, env);
}
function nodes(root: unknown): Node[] {
  if (Array.isArray(root)) return root.flatMap(nodes);
  if (!root || typeof root !== 'object') return [];
  if ('type' in root && 'props' in root) {
    const node = root as Node;
    return [node, ...nodes(node.props.children)];
  }
  return Object.values(root).flatMap(nodes);
}
function texts(root: unknown): string[] {
  return nodes(root).filter(n => n.type === 'Text').map(n => [n.props.children].flat().join(''));
}
const payload = buildPayloadAt({ latitude: 59.3293, longitude: 18.0686 }, DEFAULT_SETTINGS,
  Date.parse('2026-10-17T10:00:00Z'), 'Stockholm');
const activity: PrayerActivityProps = {
  nextKey: 'isha', nextArabic: 'ʿIshāʾ', nextSwedish: 'Nattbönen', nextTime: '19:30',
  nextAtMs: Date.parse('2026-10-17T17:30:00Z'), startedAtMs: Date.parse('2026-10-17T16:30:00Z'),
  isMarker: false, arrivedTitle: 'Dags för ʿIshāʾ', followingArabic: 'Fajr', followingTime: '05:30',
};

describe('serialized prayer surface layouts', () => {
  it.each(['systemSmall', 'systemMedium', 'systemLarge', 'accessoryInline', 'accessoryCircular', 'accessoryRectangular'])(
    'clears expired prayer data in %s', (widgetFamily) => {
      const entries = buildTimeline({ latitude: 59.3293, longitude: 18.0686 }, DEFAULT_SETTINGS,
        'Stockholm', Date.parse('2026-10-17T10:00:00Z'));
      const expired = entries[entries.length - 1]!.props;
      const tree = render(PrayerTimesWidget, expired, { widgetFamily });
      expect(nodes(tree).some(node => 'date' in node.props)).toBe(false);
      expect(nodes(tree).some(node => 'timerInterval' in node.props)).toBe(false);
      expect(texts(tree).join(' ')).not.toContain(payload.nextTime);
      expect(texts(tree).join(' ')).toContain('Öppna appen');
    },
  );
  it('identifies tomorrow in the inline text and circular spoken time', () => {
    const next = { ...payload, nextArabic: 'Fajr', nextTime: '04:50', nextIsTomorrow: true };
    const inline = (nextIsTomorrow: boolean) => texts(render(PrayerTimesWidget,
      { ...next, nextIsTomorrow }, { widgetFamily: 'accessoryInline' }));
    expect(inline(true)).toEqual(['Fajr i morgon 04:50']);
    expect(inline(false)).toEqual(['Fajr 04:50']);
    const circle = render(PrayerTimesWidget, next, { widgetFamily: 'accessoryCircular' });
    expect(texts(circle)).toEqual(['Fajr', '04:50']);
    expect(nodes(circle).find(n => n.type === 'VStack')?.props.modifiers).toContainEqual({
      modifier: 'accessibilityLabel', args: ['Fajr i morgon klockan 04:50'],
    });
  });
  it.each([{ isLuminanceReduced: true }, { levelOfDetail: 'simplified' }])(
    'keeps the fixed time without a ticking second line in %o', env => {
      const tree = render(PrayerTimesWidget, { ...payload, showSeconds: true }, { widgetFamily: 'accessoryRectangular', ...env });
      expect(texts(tree)).toContain(`${payload.nextArabic}  ${payload.nextTime}`);
      expect(texts(tree)).not.toContain('om');
      expect(nodes(tree).some(n => n.props.countsDown)).toBe(false);
    });
  it('omits unavailable polar times without prompting a redundant reload', () => {
    const polar = { ...payload, nextArabic: '', nextTime: '–', nextAtMs: null, tomorrowFajr: '–',
      rows: payload.rows.map(row => ({ ...row, isNext: false, time: row.isMarker ? '–' : row.time })) };
    const large = texts(render(PrayerTimesWidget, polar, { widgetFamily: 'systemLarge' })).join(' ');
    expect(large).not.toContain('Soluppgång');
    expect(large).not.toContain('Fajr i morgon');
    for (const widgetFamily of ['accessoryCircular', 'accessoryInline', 'accessoryRectangular']) {
      const tree = render(PrayerTimesWidget, polar, { widgetFamily });
      expect(texts(tree).join(' ')).toContain('Ingen tid');
      expect(nodes(tree).some(n => n.props.countsDown)).toBe(false);
    }
  });
  it('renders an iOS first-launch placeholder without app state', () => {
    const tree = render(PrayerTimesWidget, null, { widgetFamily: 'systemSmall' });
    expect(texts(tree)).toContain('Bönetider');
    expect(texts(tree).join(' ')).toContain('Öppna appen');
  });
  it('shows only the next prayer and time in an iOS simplified medium widget', () => {
    const tree = render(PrayerTimesWidget, payload, { widgetFamily: 'systemMedium', levelOfDetail: 'simplified' });
    expect(texts(tree)).toContain(payload.nextArabic);
    expect(texts(tree)).toContain(payload.nextTime);
    expect(texts(tree)).not.toContain('Stockholm');
    expect(texts(tree)).not.toContain(payload.nextSwedish);
    expect(texts(tree)).toHaveLength(3);
  });
  it('draws the solar horizon and five prayers in the medium widget', () => {
    const tree = render(PrayerTimesWidget, payload, { widgetFamily: 'systemMedium' });
    for (const row of payload.rows.filter(row => !row.isMarker)) expect(texts(tree)).toContain(row.isNext ? '• ' + row.arabic : row.arabic);
    expect(texts(tree)).not.toContain('Shurūq');
    expect(nodes(tree).filter(node => node.type === 'Circle')).toHaveLength(2);
  });
  it.each(
    ['systemSmall', 'systemMedium', 'systemLarge'].flatMap(widgetFamily =>
      ['light', 'dark'].flatMap(colorScheme =>
        [
          { altitude: -7, rising: true, label: 'Gryning' },
          { altitude: 15, rising: true, label: 'Dagsljus' },
          { altitude: -7, rising: false, label: 'Skymning' },
          { altitude: -20, rising: false, label: 'Natt' },
        ].map(phase => ({ widgetFamily, colorScheme, ...phase })),
      ),
    ),
  )('draws $label directly on the $colorScheme $widgetFamily surface', ({
    widgetFamily, colorScheme, altitude, rising, label,
  }) => {
    const solar = { ...payload.solar, altitude, rising };
    const sky = skyAt(altitude, rising);
    const tree = render(PrayerTimesWidget, { ...payload, solar, sky }, { widgetFamily, colorScheme });
    const chart = nodes(tree).find(node => node.type === 'ZStack');
    expect(chart?.props.modifiers).toContainEqual({
      modifier: 'accessibilityLabel', args: [`Solens läge, ${label}`],
    });
    const shapes = nodes(chart?.props.children);
    expect(shapes.some(node => node.type === 'RoundedRectangle')).toBe(false);
    expect(shapes.filter(node => node.type === 'Circle')).toHaveLength(widgetFamily === 'systemSmall' && label === 'Natt' ? 7 : 2);
    expect(tree.props.modifiers).toContainEqual({
      modifier: 'containerBackground', args: [expect.objectContaining({
        type: 'linearGradient', colors: (colorScheme === 'dark' ? sky.dark : sky.light).slice(0, 2),
      }), 'widget'],
    });
  });
  it('shows both city and Hijri date and truncates a long city label', () => {
    const location = 'Södra Sandby och Sularps samhälle';
    const tree = render(PrayerTimesWidget, { ...payload, location }, { widgetFamily: 'systemMedium' });
    expect(texts(tree)).toContain(location);
    expect(texts(tree)).not.toContain(payload.nextSwedish);
    expect(texts(tree)).toContain(payload.hijri);
    const footer = nodes(tree).find(node => node.props.children === location)!;
    expect(footer.props.modifiers).toEqual(expect.arrayContaining([
      { modifier: 'font', args: [{ size: 11 }] },
      { modifier: 'lineLimit', args: [1] },
      { modifier: 'truncationMode', args: ['tail'] },
    ]));
  });
  it.each(['systemSmall', 'systemMedium'])(
    'shows the Hijri date even when location is unavailable in %s', (widgetFamily) => {
      const tree = render(PrayerTimesWidget, { ...payload, location: '' }, { widgetFamily });
      expect(texts(tree)).toContain(payload.hijri);
      expect(texts(tree).join(' ')).toContain(payload.nextTime);
    },
  );
  it('shows the Fajr deadline in a promoted widget and keeps Ẓuhr next in the schedule', () => {
    const dawn = buildPayloadAt({ latitude: 59.3293, longitude: 18.0686 }, DEFAULT_SETTINGS,
      Date.parse('2026-03-20T04:30:00Z'), 'Stockholm');
    expect(dawn.nextKey).toBe('dhuhr');
    expect(dawn.fajrEndMs).toBeDefined();
    const tree = render(PrayerTimesWidget, dawn, { widgetFamily: 'systemMedium' });
    expect(texts(tree)).toContain(`Fajr slutar  ${dawn.fajrEndTime}`);
    expect(texts(tree)).toContain('• Ẓuhr');
    expect(nodes(tree).find(n => n.props.countsDown)?.props.timerInterval)
      .toMatchObject({ upper: new Date(dawn.fajrEndMs!) });
    expect(tree.props.modifiers).toContainEqual({ modifier: 'widgetURL', args: ['islamse:///widget/prayer-times'] });
  });

  it('keeps the small heading for day changes only during normal prayer times', () => {
    const small = { widgetFamily: 'systemSmall' };
    const today = { ...payload, nextIsTomorrow: false };
    expect(texts(render(PrayerTimesWidget, today, small))).not.toContain('Nästa bön');
    expect(texts(render(PrayerTimesWidget, { ...today, nextIsTomorrow: true }, small))).toContain('I morgon');
  });
  it('keeps tomorrow and sunrise explicit with quiet sentence-case headings', () => {
    const tomorrow = render(PrayerTimesWidget, { ...payload, nextIsTomorrow: true }, { widgetFamily: 'systemMedium' });
    expect(texts(tomorrow)).toContain('I morgon');
    const sunrise = { ...payload, nextIsTomorrow: false,
      rows: payload.rows.map(row => ({ ...row, isNext: row.isMarker })) };
    expect(texts(render(PrayerTimesWidget, sunrise, { widgetFamily: 'systemSmall' }))).toContain('Fajr slutar');
  });
  it.each(['systemMedium', 'systemLarge'])('opens each resolved prayer on its own date in %s', widgetFamily => {
    const links = (data: unknown) => nodes(render(PrayerTimesWidget, data, { widgetFamily }))
      .filter(n => n.type === 'Link' && String(n.props.destination).includes('?preview=')).map(n => n.props.destination);
    expect(links(payload)).toEqual(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']
      .map(key => `islamse:///widget/prayer-times?preview=2026-10-17/${key}`));
    expect(links({ ...payload, prayerDate: undefined })).toEqual([]);
    expect(links({ ...payload, rows: payload.rows.map(row => ({ ...row, time: '–' })) })).toEqual([]);
  });

  it.each(['systemSmall', 'systemMedium', 'systemLarge'])(
    'uses native minute precision until the final minute in %s', widgetFamily => {
      const timer = (showSeconds?: boolean) => nodes(render(PrayerTimesWidget,
        { ...payload, showSeconds }, { widgetFamily })).find(n => n.props.countsDown)?.props;
      expect(timer()?.minutePrecision).toBe(true);
      expect(timer()?.modifiers).toContainEqual({ modifier: 'environment', args: ['locale', 'sv_SE'] });
      expect(timer(true)?.minutePrecision).toBe(false);
    },
  );

  it('keeps the absolute time without ticking on the dimmed small widget', () => {
    const tree = render(PrayerTimesWidget, { ...payload, showSeconds: true },
      { widgetFamily: 'systemSmall', isLuminanceReduced: true });
    expect(texts(tree)).toContain(payload.nextTime);
    expect(nodes(tree).some(node => node.props.countsDown)).toBe(false);
  });

  it('gives the large widget tomorrow’s Fajr and a live countdown', () => {
    const tree = render(PrayerTimesWidget, payload, { widgetFamily: 'systemLarge' });
    expect(texts(tree)).toContain('Fajr i morgon');
    expect(texts(tree)).toContain(payload.tomorrowFajr);
    const timer = nodes(tree).find(node => node.props.countsDown === true);
    expect(timer?.props.timerInterval).toMatchObject({ upper: new Date(payload.nextAtMs!) });
  });
  it.each(['systemSmall', 'systemMedium', 'systemLarge', 'accessoryInline', 'accessoryCircular', 'accessoryRectangular'])(
    'provides exactly one whole-widget destination for %s', (widgetFamily) => {
      const tree = render(PrayerTimesWidget, payload, { widgetFamily });
      const links = nodes(tree).flatMap(node => (node.props.modifiers ?? []) as { modifier: string; args: unknown[] }[])
        .filter(modifier => modifier.modifier === 'widgetURL');
      expect(links).toEqual([{ modifier: 'widgetURL', args: ['islamse:///widget/prayer-times?preview=2026-10-17/' + payload.nextKey] }]);
    },
  );
  it('keeps shortcuts independent of the selected secondary information', () => {
    const tree = render(PrayerTimesWidget, payload, { widgetFamily: 'systemLarge', configuration: { detail: 'times' } });
    expect(texts(tree)).not.toContain(payload.hijri);
    expect(texts(tree)).not.toContain(payload.location);
    const links = nodes(tree).map(node => node.props.destination);
    expect(links).toContain('islamse:///widget/prayer-times?shortcut=qibla');
    expect(links).toContain('islamse:///widget/prayer-times?shortcut=calendar');
    expect(links).not.toContain('islamse:///widget/prayer-times?shortcut=manen');
  });
  it.each(['systemSmall', 'systemMedium', 'systemLarge'])(
    'moves the sun over a fixed horizon and fades to a night dot in %s', widgetFamily => {
      const artwork = (hourAngle: number, altitude: number) => {
        const tree = render(PrayerTimesWidget, { ...payload, solar: { hourAngle, altitude } }, { widgetFamily });
        const disc = nodes(tree).filter(n => n.type === 'Circle')[1]!;
        const modifiers = disc.props.modifiers as { modifier: string; args: Record<string, number>[] }[];
        const value = (name: string) => modifiers.find(m => m.modifier === name)!.args[0]!;
        const lines = nodes(tree).filter(n => n.type === 'Rectangle');
        return { x: value('offset').x!, y: value('offset').y!, width: value('frame').width!, lines, horizon: lines[0] };
      };
      const dawn = artwork(-90, 0), noon = artwork(0, 40), dusk = artwork(90, 0), night = artwork(170, -18);
      expect(dawn.x).toBeLessThan(noon.x);
      expect(dusk.x).toBeGreaterThan(noon.x);
      expect(noon.y).toBeLessThan(0);
      expect(night.y).toBeGreaterThan(0);
      expect(night.width).toBeLessThan(noon.width);
      expect(dawn.horizon).toEqual(noon.horizon);
      expect(dusk.lines).toHaveLength(3);
      expect(noon.lines).toHaveLength(1);
    });
  it.each([false, true])('keeps only the prayer and clock in the Lock Screen circle (seconds %s)', showSeconds => {
    const tree = render(PrayerTimesWidget, { ...payload, showSeconds }, { widgetFamily: 'accessoryCircular' });
    expect(texts(tree)).toEqual([payload.nextArabic, payload.nextTime]);
    expect(nodes(tree).some(n => n.type === 'ProgressView' || 'timerInterval' in n.props)).toBe(false);
  });
  it.each([undefined, false, true])('uses Swedish om and one Lock Screen timer with final-minute precision (seconds %s)', showSeconds => {
    const tree = render(PrayerTimesWidget, { ...payload, showSeconds }, { widgetFamily: 'accessoryRectangular' });
    const timers = nodes(tree).filter(n => 'timerInterval' in n.props);
    expect(timers).toHaveLength(1);
    expect(timers[0]).toMatchObject({ type: 'Text', props: {
      minutePrecision: !showSeconds, countsDown: true, timerInterval: { upper: new Date(payload.nextAtMs!) },
    } });
    expect(timers[0]?.props.modifiers).toContainEqual({ modifier: 'environment', args: ['locale', 'sv_SE'] });
    expect(texts(tree)).toContain('om');
    expect(texts(tree)).toContain(`${payload.nextArabic}  ${payload.nextTime}`);
    expect(texts(render(PrayerTimesWidget, { gallery: true }, { widgetFamily: 'accessoryRectangular' })))
      .not.toContain('om');
  });
  it('suppresses unsupported artwork in accented mode', () => {
    const quiet = render(PrayerTimesWidget, payload, { widgetFamily: 'systemSmall', widgetRenderingMode: 'accented' });
    expect(nodes(quiet).some(node => node.type === 'Circle')).toBe(false);
    expect(texts(quiet)).toContain(payload.nextTime);
  });
  it('keeps sample times exclusive to the gallery', () => {
    const env = { widgetFamily: 'systemSmall' };
    expect(texts(render(PrayerTimesWidget, { gallery: true }, env))).toContain('18:42');
    expect(texts(render(PrayerTimesWidget, {}, env))).not.toContain('18:42');
  });
  it('keeps the arrived state in a simplified Live Activity', () => {
    const tree = render(PrayerLiveActivity, activity, { levelOfDetail: 'simplified', isStale: true });
    expect(texts(tree.banner)).toEqual([activity.arrivedTitle, '19:30']);
    expect(nodes(tree.banner).some(n => 'timerInterval' in n.props)).toBe(false);
  });
  it.each([{ isLuminanceReduced: true }, { levelOfDetail: 'simplified' }])(
    'shows only fixed times across Live Activity surfaces in %j', env => {
      const tree = render(PrayerLiveActivity, activity, env);
      expect(texts(tree.banner)).toEqual(['ʿIshāʾ', '19:30']);
      expect(texts(tree.bannerSmall)).toEqual(['ʿIshāʾ', '19:30']);
      expect(texts(tree.compactTrailing)).toEqual(['19:30']);
      expect(nodes(tree).some(n => 'timerInterval' in n.props)).toBe(false);
      const dawn = render(PrayerLiveActivity, { ...activity, isMarker: true, nextTime: '06:20' }, env);
      expect(texts(dawn.banner)).toEqual(['Fajr slutar', '06:20']);
    });
  it('restores a single native countdown and labelled clock time when awake', () => {
    const tree = render(PrayerLiveActivity, activity, { isLuminanceReduced: false });
    for (const view of [tree.banner, tree.bannerSmall, tree.compactTrailing, tree.expandedBottom]) {
      const timers = nodes(view).filter(n => 'timerInterval' in n.props);
      expect(timers).toHaveLength(1);
      expect(timers[0]).toMatchObject({ type: 'Text', props: {
        countsDown: true, timerInterval: { upper: new Date(activity.nextAtMs) },
      } });
    }
    expect(texts(tree.banner).filter(Boolean)).toEqual(['NÄSTA BÖN', 'ʿIshāʾ', 'Nattbönen', 'kl. 19:30']);
    expect(texts(tree.expandedTrailing)).toEqual(['kl. 19:30']);
    expect(texts(tree.compactLeading)).toEqual(['ʿIshāʾ']);
  });
  it('names the end of Fajr consistently without presenting sunrise as a prayer', () => {
    const sunrise = { ...activity, nextKey: 'sunrise', nextArabic: 'Shurūq', nextSwedish: 'Soluppgång',
      isMarker: true, nextTime: '06:20' };
    const tree = render(PrayerLiveActivity, sunrise, {});
    expect(texts(tree.banner).filter(Boolean)).toEqual(['Fajr slutar', 'Soluppgång', 'kl. 06:20']);
    expect(texts(tree.compactLeading)).toEqual(['Fajr slutar']);
    expect(texts(tree.expandedLeading)).toEqual(['Fajr slutar']);
  });
  it('drops all timers when the prayer arrives', () => {
    const tree = render(PrayerLiveActivity, activity, { isStale: true });
    expect(nodes(tree).some(n => 'timerInterval' in n.props)).toBe(false);
    expect(texts(tree.banner)).toEqual([activity.arrivedTitle, '19:30', 'Därefter Fajr', '05:30']);
  });
  it('renders both Android notification sizes with a fixed time, not stale remaining minutes', () => {
    const tree = render(PrayerOngoingNotification, activity, { colorScheme: 'dark' });
    expect(texts(tree.collapsed)[0]).toContain('19:30');
    expect(texts(tree.expanded).join(' ')).toContain('Därefter Fajr 05:30');
    expect(nodes(tree).every(n => ['Text', 'Column'].includes(n.type))).toBe(true);
  });
});
