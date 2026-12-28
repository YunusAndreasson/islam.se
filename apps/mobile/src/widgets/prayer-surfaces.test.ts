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

jest.mock('expo-widgets', () => ({
  createWidget: jest.fn((name: string, layout: unknown) => ({ name, layout })),
  createLiveActivity: jest.fn((name: string, layout: unknown) => ({ name, layout })),
}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));

const components = ['ProgressView', 'Link', 'Text', 'VStack', 'HStack', 'Spacer', 'Divider', 'ZStack', 'AccessoryWidgetBackground',
  'Circle', 'Rectangle', 'RoundedRectangle'];
const modifiers = ['progressViewStyle', 'accessibilityElement', 'accessibilityLabel', 'background', 'cornerRadius', 'frame', 'offset', 'rotationEffect',
  'containerBackground', 'dynamicTypeSize', 'environment', 'font', 'foregroundStyle', 'kerning',
  'lineLimit', 'minimumScaleFactor', 'monospacedDigit', 'multilineTextAlignment', 'padding',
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
const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
const FAMILIES = ['systemSmall', 'systemMedium', 'systemLarge', 'accessoryInline', 'accessoryCircular', 'accessoryRectangular'];
const payload = buildPayloadAt(STOCKHOLM, DEFAULT_SETTINGS, Date.parse('2026-10-17T10:00:00Z'), 'Stockholm');
const hero = payload.hero!;
/** Stockholm, 23 December 2026: Fajr 06:11, sunrise 08:37, 11:52, 12:47, 14:56, 17:23. */
const december = (clock: string) =>
  buildPayloadAt(STOCKHOLM, DEFAULT_SETTINGS, Date.parse(`2026-12-23T${clock}:00+01:00`), 'Stockholm');
const spoken = (root: unknown) => nodes(root).flatMap(n => (n.props.modifiers ?? []) as { modifier: string; args: unknown[] }[])
  .filter(m => m.modifier === 'accessibilityLabel').map(m => m.args[0]);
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
    const inline = (clock: string) => texts(render(PrayerTimesWidget, december(clock), { widgetFamily: 'accessoryInline' }));
    expect(inline('17:40')).toEqual(['Fajr i morgon 06:11']);
    expect(inline('05:30')).toEqual(['Fajr 06:11']);
    const circle = render(PrayerTimesWidget, december('17:40'), { widgetFamily: 'accessoryCircular' });
    expect(texts(circle)).toEqual(['Fajr', '06:11']);
    expect(spoken(circle)).toEqual(['Fajr i morgon klockan 06:11']);
  });

  // The Lock Screen used to say »Ẓuhr 11:52« while the Home Screen said »Fajr slutar 08:37«.
  it.each(FAMILIES)('leads with the end of Fajr, then Ẓuhr, in %s', widgetFamily => {
    const shown = (clock: string) => {
      const tree = render(PrayerTimesWidget, december(clock), { widgetFamily });
      return [...texts(tree), ...spoken(tree)].join(' ');
    };
    expect(shown('06:30')).toMatch(/Fajr slutar +(klockan )?08:37/);
    expect(shown('09:00')).toMatch(/Ẓuhr +(klockan )?11:52/);
  });
  it.each(FAMILIES)('says that a prayer has just begun in %s, without a countdown', widgetFamily => {
    const tree = render(PrayerTimesWidget, december('14:57'), { widgetFamily });
    const all = [...texts(tree), ...spoken(tree)].join(' ');
    expect(all).toMatch(/Dags för +Maghrib/);
    expect(all).toContain('14:56');
    expect(nodes(tree).some(n => n.props.countsDown)).toBe(false);
    if (!['accessoryInline', 'accessoryCircular'].includes(widgetFamily)) expect(texts(tree)).toContain('Därefter ʿIshāʾ 17:23');
  });
  it('gives the Lock Screen rectangle at most three lines', () => {
    const lines = (clock: string) => texts(render(PrayerTimesWidget, december(clock), { widgetFamily: 'accessoryRectangular' }))
      .filter(line => line);
    expect(lines('09:00')).toEqual(['Ẓuhr  11:52', 'om', 'Därefter ʿAṣr 12:47']);
    expect(lines('06:30')).toEqual(['Fajr slutar  08:37', 'om', 'Därefter Ẓuhr 11:52']);
    expect(lines('14:57')).toEqual(['Dags för', 'Maghrib  14:56', 'Därefter ʿIshāʾ 17:23']);
    expect(lines('17:40')).toEqual(['I morgon', 'Fajr  06:11', 'om']);
  });
  it('fits all five times in the Lock Screen rectangle when asked to', () => {
    const env = { widgetFamily: 'accessoryRectangular', configuration: { detail: 'times' } };
    const today = render(PrayerTimesWidget, december('09:00'), env);
    expect(texts(today)).toEqual(['Fajr', '06:11', 'Ẓuhr', '11:52', 'ʿAṣr', '12:47', 'Maghrib', '14:56', 'ʿIshāʾ', '17:23']);
    expect(texts(render(PrayerTimesWidget, december('17:40'), env)).at(-1)).toBe('i morgon');
    // Nothing stored yet: the same prompt as the other rectangle.
    expect(texts(render(PrayerTimesWidget, null, env))).toEqual(['Bönetider', 'Öppna appen']);
  });
  it.each(FAMILIES)('still reads a schedule stored before the update in %s', widgetFamily => {
    const { hero: _, note: __, maghribToday: ___, settles: ____, ...old } = december('09:00');
    const tree = render(PrayerTimesWidget, old, { widgetFamily });
    expect([...texts(tree), ...spoken(tree)].join(' ')).toMatch(/Ẓuhr +(klockan )?11:52/);
    const evening = render(PrayerTimesWidget, { ...old, nextArabic: 'Fajr', nextTime: '06:11', nextIsTomorrow: true }, { widgetFamily });
    expect([...texts(evening), ...spoken(evening)].join(' ')).toMatch(/i morgon/i);
  });
  it('asks for the app after a change of time zone', () => {
    const zone = { status: 'zone', rows: [], theme: 'system' };
    expect(texts(render(PrayerTimesWidget, zone, { widgetFamily: 'systemMedium' }))).toContain('Ny tidszon. Öppna appen för rätt tider.');
    expect(texts(render(PrayerTimesWidget, zone, { widgetFamily: 'accessoryRectangular' }))).toEqual(['Ny tidszon', 'Öppna appen']);
    expect(texts(render(PrayerTimesWidget, zone, { widgetFamily: 'accessoryInline' })).join()).toContain('Öppna appen');
  });
  it('is light on dark in StandBy even with the light theme, and drops what is not news', () => {
    const env = { widgetFamily: 'systemSmall', colorScheme: 'light', showsContainerBackground: false };
    const tree = render(PrayerTimesWidget, { ...payload, theme: 'light' }, env);
    const colours = nodes(tree).flatMap(n => (n.props.modifiers ?? []) as { modifier: string; args: unknown[] }[])
      .filter(m => m.modifier === 'foregroundStyle').map(m => m.args[0]);
    expect(new Set(colours)).toEqual(new Set(['#fff5e3', '#ffda92']));
    expect(nodes(tree).some(n => n.type === 'Circle')).toBe(false);
    expect(texts(tree)).not.toContain('Stockholm');
  });
  it.each([{ isLuminanceReduced: true }, { levelOfDetail: 'simplified' }])(
    'keeps the fixed time without a ticking second line in %o', env => {
      const tree = render(PrayerTimesWidget, { ...payload, showSeconds: true }, { widgetFamily: 'accessoryRectangular', ...env });
      expect(texts(tree)).toContain(`${hero.title}  ${hero.time}`);
      expect(texts(tree)).not.toContain('om');
      expect(nodes(tree).some(n => n.props.countsDown)).toBe(false);
    });
  it('omits unavailable polar times without prompting a redundant reload', () => {
    const polar = { ...payload, hero: undefined, nextArabic: '', nextTime: '–', nextAtMs: null, tomorrowFajr: undefined,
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
    expect(texts(tree)).toEqual([hero.title, hero.time]);
    expect(texts(render(PrayerTimesWidget, december('17:40'), { widgetFamily: 'systemMedium', levelOfDetail: 'simplified' })))
      .toEqual(['I morgon', 'Fajr', '06:11']);
  });
  it('draws the solar horizon and five prayers in the medium widget', () => {
    const tree = render(PrayerTimesWidget, payload, { widgetFamily: 'systemMedium' });
    for (const row of payload.rows.filter(row => !row.isMarker)) expect(texts(tree)).toContain(row.arabic);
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
    expect(texts(tree)).toContain(payload.hijri);
    const footer = nodes(tree).find(node => node.props.children === location)!;
    expect(footer.props.modifiers).toEqual(expect.arrayContaining([
      { modifier: 'font', args: [{ textStyle: 'caption2' }] },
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
  it('counts down to the end of Fajr and keeps Ẓuhr next in the schedule', () => {
    const dawn = december('06:30');
    const tree = render(PrayerTimesWidget, dawn, { widgetFamily: 'systemMedium' });
    expect(texts(tree)).toContain('Fajr slutar  08:37');
    expect(spoken(tree)).toEqual(expect.arrayContaining(['Fajr, pågår nu, började 06:11', 'Ẓuhr, nästa bön, klockan 11:52']));
    expect(nodes(tree).find(n => n.props.countsDown)?.props.timerInterval)
      .toMatchObject({ upper: new Date(dawn.hero!.atMs!) });
    // The same time twice on one widget says nothing the second time.
    expect(texts(render(PrayerTimesWidget, dawn, { widgetFamily: 'systemLarge' })).join(' ')).not.toContain('Soluppgång 08:37');
  });

  it('labels only what is out of the ordinary', () => {
    const small = { widgetFamily: 'systemSmall' };
    expect(texts(render(PrayerTimesWidget, december('09:00'), small))).toEqual(['Ẓuhr', '11:52', '', 'Stockholm']);
    expect(texts(render(PrayerTimesWidget, december('17:40'), small))[0]).toBe('I morgon');
  });
  it('shows tomorrow’s table under »I morgon« after ʿIshāʾ', () => {
    const tree = render(PrayerTimesWidget, december('17:40'), { widgetFamily: 'systemLarge' });
    expect(texts(tree)).toContain('I morgon');
    expect(texts(tree)).toContain('12:48');
    expect(texts(tree)).not.toContain('12:47');
    expect(texts(tree)).toContain('Soluppgång 08:38');
    expect(texts(tree)).not.toContain('Fajr i morgon');
  });
  it('gives the note about midnight the place of the date', () => {
    const kiruna = buildPayloadAt({ latitude: 67.86, longitude: 20.23 }, DEFAULT_SETTINGS,
      Date.parse('2026-06-02T12:00:00+02:00'), 'Kiruna');
    for (const detail of ['automatic', 'times']) {
      const shown = texts(render(PrayerTimesWidget, kiruna, { widgetFamily: 'systemMedium', configuration: { detail } }));
      expect(shown).toContain('Maghrib efter midnatt');
      expect(shown).not.toContain(kiruna.hijri);
    }
  });
  // Taps on single times have opened the live timetable since 13 December. Five links to one
  // place are five stops for VoiceOver and nothing else.
  it.each(['systemMedium', 'systemLarge'])('makes each prayer one spoken phrase and no link in %s', widgetFamily => {
    const tree = render(PrayerTimesWidget, december('12:30'), { widgetFamily });
    expect(spoken(tree)).toEqual(expect.arrayContaining(['Fajr, klockan 06:11', 'Ẓuhr, pågår nu, började 11:52',
      'ʿAṣr, nästa bön, klockan 12:47', 'Maghrib, klockan 14:56', 'ʿIshāʾ, klockan 17:23']));
    const links = nodes(tree).filter(n => n.type === 'Link').map(n => String(n.props.destination));
    expect(links.every(link => link.includes('?shortcut='))).toBe(true);
    expect(links).toHaveLength(widgetFamily === 'systemLarge' ? 3 : 1);
  });
  // »om 8 timmar 53 minuter« and »Därefter Maghrib 14:56« were cut in the small widget.
  it.each(FAMILIES.filter(family => family !== 'accessoryInline'))('shrinks every line before cutting it in %s', widgetFamily => {
    for (const clock of ['06:30', '09:00', '14:57', '17:40']) {
      const tree = render(PrayerTimesWidget, december(clock), { widgetFamily });
      const smallest = (n: Node) => (n.props.modifiers as { modifier: string; args: unknown[] }[]).flat()
        .find(m => m.modifier === 'minimumScaleFactor')?.args[0];
      const lines = nodes(tree).filter(n => n.type === 'Text' && !['om', 'Stockholm'].includes(texts(n)[0]!));
      expect(lines.filter(n => !n.props.countsDown && smallest(n) !== 0.5).map(n => texts(n)[0])).toEqual([]);
      // iOS may draw live text at its smallest allowed size, so the countdown is not let down to half.
      expect(lines.filter(n => n.props.countsDown && smallest(n) !== 0.75)).toEqual([]);
    }
  });
  // »om 11 timmar, 42 minuter« was cut in the small widget on every iPhone (1.3.42).
  it('gives the countdown the whole line in the small widget', () => {
    const line = (widgetFamily: string) => {
      const tree = render(PrayerTimesWidget, december('17:40'), { widgetFamily });
      const timer = nodes(tree).find(n => n.props.countsDown)!;
      return { om: texts(tree).includes('om'), size: (timer.props.modifiers as { modifier: string; args: unknown[] }[])
        .find(m => m.modifier === 'dynamicTypeSize')?.args[0] };
    };
    expect(line('systemSmall')).toEqual({ om: false, size: { max: 'large' } });
    for (const family of ['systemMedium', 'systemLarge', 'accessoryRectangular']) {
      expect(line(family)).toEqual({ om: true, size: undefined });
    }
  });
  it('follows the reader’s text size within what each frame has room for', () => {
    const cap = (widgetFamily: string) => (render(PrayerTimesWidget, payload, { widgetFamily }).props.modifiers as
      { modifier: string; args: { max: string }[] }[]).find(m => m.modifier === 'dynamicTypeSize')?.args[0]?.max;
    expect(FAMILIES.map(cap)).toEqual(['xxLarge', 'xLarge', 'xxLarge', undefined, 'xLarge', 'xLarge']);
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

  it.each(['systemSmall', 'systemMedium', 'systemLarge'])('keeps the absolute time without ticking when %s is dimmed', widgetFamily => {
    const tree = render(PrayerTimesWidget, { ...payload, showSeconds: true }, { widgetFamily, isLuminanceReduced: true });
    expect(texts(tree).join(' ')).toContain(hero.time);
    expect(texts(tree)).not.toContain('om');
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
      expect(links).toEqual([{ modifier: 'widgetURL', args: ['islamse:///widget/prayer-times'] }]);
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
});
