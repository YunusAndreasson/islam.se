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
const modifiers = ['progressViewStyle', 'accessibilityLabel', 'background', 'cornerRadius', 'frame', 'offset', 'rotationEffect',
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
      expect(texts(tree)).toContain(widgetFamily === 'accessoryCircular' ? '–' : 'Bönetider');
    },
  );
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
    expect(shapes.filter(node => node.type === 'Circle')).toHaveLength(2);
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

  it.each(['systemSmall', 'systemMedium', 'systemLarge', 'accessoryRectangular'])(
    'uses native minute precision until the final minute in %s', widgetFamily => {
      const timer = (showSeconds?: boolean) => nodes(render(PrayerTimesWidget,
        { ...payload, showSeconds }, { widgetFamily })).find(n => n.props.countsDown)?.props;
      expect(timer()?.minutePrecision).toBe(true);
      expect(timer(true)?.minutePrecision).toBe(false);
    },
  );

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
  it('shows a real interval for the circular ring and suppresses unsupported artwork', () => {
    const ring = render(PrayerTimesWidget, payload, { widgetFamily: 'accessoryCircular' });
    expect(nodes(ring).find(node => node.type === 'ProgressView')?.props.timerInterval)
      .toEqual({ lower: new Date(payload.previousAtMs!), upper: new Date(payload.nextAtMs!) });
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
  it('keeps the normal Live Activity countdown system-rendered', () => {
    const tree = render(PrayerLiveActivity, activity, {});
    expect(nodes(tree.banner).some(n => 'timerInterval' in n.props)).toBe(true);
  });
  it('renders both Android notification sizes with a fixed time, not stale remaining minutes', () => {
    const tree = render(PrayerOngoingNotification, activity, { colorScheme: 'dark' });
    expect(texts(tree.collapsed)[0]).toContain('19:30');
    expect(texts(tree.expanded).join(' ')).toContain('Därefter Fajr 05:30');
    expect(nodes(tree).every(n => ['Text', 'Column'].includes(n.type))).toBe(true);
  });
});
