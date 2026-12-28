// Expo serializes just this function. Keep runtime helpers inside it.
import {
  AccessoryWidgetBackground, Circle, Divider, HStack, Link, Rectangle,
  Spacer, Text, VStack, ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityElement, accessibilityLabel, background, containerBackground, cornerRadius, dynamicTypeSize, environment, font, foregroundStyle,
  frame, lineLimit, minimumScaleFactor, monospacedDigit, offset, padding,
  truncationMode, widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetHero, WidgetPayload } from '@/widget/payload';

type Configuration = { detail: 'automatic' | 'city' | 'hijri' | 'times' };

function PrayerTimesWidgetLayout(rawPayload: WidgetPayload, env: WidgetEnvironment<Configuration>) {
  'widget';

  // Only the gallery snapshot provider supplies this flag. Never put examples in a timeline.
  const gallery = (rawPayload as { gallery?: boolean } | null)?.gallery;
  const p: Partial<WidgetPayload> = gallery ? {
    location: 'Stockholm', tomorrowFajr: '04:51',
    hero: { kind: 'next', title: 'Maghrib', time: '18:42', then: 'Därefter ʿIshāʾ 20:14' },
    sky: { label: 'Solnedgång', light: ['#f5bc9b', '#ffefce', '#d75728'], dark: ['#40273d', '#613628', '#ffcf7e'] },
    rows: ['Fajr', 'Ẓuhr', 'ʿAṣr', 'Maghrib', 'ʿIshāʾ'].map((arabic, i) => ({
      arabic, key: (['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const)[i]!,
      time: ['04:49', '12:32', '15:39', '18:42', '20:14'][i]!,
      isMarker: false, isNext: i === 3, isCurrent: i === 2,
    })),
  } : rawPayload ?? {};
  const family = env.widgetFamily;
  const detail = env.configuration?.detail ?? 'automatic';
  // StandBy and the iPad Lock Screen take the background away and show the widget on black or
  // on the wallpaper. A reader's light theme would leave near-black text there.
  const bare = (env as { showsContainerBackground?: boolean }).showsContainerBackground === false;
  const dark = bare || p.theme === 'dark' || (p.theme !== 'light' && env.colorScheme === 'dark');
  const mono = env.widgetRenderingMode === 'accented' || env.widgetRenderingMode === 'vibrant';
  const quiet = mono || bare || env.isLuminanceReduced;
  const colors = p.sky?.[dark ? 'dark' : 'light'];
  const ink = mono ? '#ffffff' : dark ? '#fff5e3' : '#191821';
  const muted = mono ? '#ffffffcc' : dark ? '#e5dfdf' : '#403743';
  const brass = mono ? ink : dark ? '#ffda92' : '#633b13';
  // widget/sky.test.ts holds these two against every sky. White on a light sky was 1.04:1.
  const fill = mono ? '#ffffff40' : dark ? '#ffffff29' : '#1918212e';
  const rows = Array.isArray(p.rows) ? p.rows : [];
  const prayers = rows.filter(row => !row.isMarker);
  // The app decides what leads (widget/payload). Without it, this is a schedule stored by
  // 1.3.34 or earlier, and the app has not been opened since the update.
  const hero: WidgetHero | null = p.hero ?? (p.nextArabic ? {
    kind: 'next', title: p.nextArabic, time: p.nextTime || '–',
    ...(p.nextIsTomorrow ? { label: 'I morgon', day: 'i morgon' } : {}),
    ...(typeof p.nextAtMs === 'number' ? { atMs: p.nextAtMs } : {}),
  } : null);
  const arrived = hero?.kind === 'arrived';
  const target = typeof hero?.atMs === 'number' && Number.isFinite(hero.atMs) ? hero.atMs : null;
  const emptyLabel = rows.length ? 'Ingen tid' : 'Öppna appen';
  const previous = p.previousAtMs;
  const base = 'islamse:///widget/prayer-times';
  const link = widgetURL(base);
  // Captions and rows follow the reader's text size as far as each frame has room for.
  const grow = dynamicTypeSize({ max: family === 'systemSmall' || family === 'systemLarge' ? 'xxLarge' : 'xLarge' });
  const root = [containerBackground(quiet || !colors
    ? mono ? '#00000000' : dark ? '#161a26' : '#f6f3ed'
    : { type: 'linearGradient', colors: [colors[0], colors[1]], startPoint: { x: 0, y: 0 }, endPoint: { x: 0, y: 1 } },
  'widget'), link, grow];
  const accessory = [containerBackground('#00000000', 'widget'), link, grow];
  // Every line shrinks before it is cut. In the small widget on an ordinary iPhone, »Därefter
  // Maghrib 14:56« needs 0.77 at the standard text size and 0.61 at the largest it follows.
  const fit = [lineLimit(1), minimumScaleFactor(0.5)];
  const tabular = monospacedDigit();
  type Style = 'caption2' | 'caption' | 'footnote' | 'subheadline' | 'callout' | 'body' | 'headline';
  const caption = (value: string, textStyle: Style = 'caption2', room = fit) => (
    <Text modifiers={[font({ textStyle }), foregroundStyle(muted), ...room]}>{value}</Text>
  );
  // The large name and time are set to fill their frame: a number is a fixed size.
  const clock = (value: string, size: number | Style, weight: 'regular' | 'medium' | 'semibold' | 'bold' = 'semibold', color = ink) => (
    <Text modifiers={[font(typeof size === 'number' ? { size, weight } : { textStyle: size, weight }), tabular, foregroundStyle(color), ...fit]}>{value}</Text>
  );
  // WidgetKit supplies the final-minute entry. Keep the timer native so
  // switching precision never requires a JavaScript clock or an app wake-up.
  const minutePrecision = !p.showSeconds;
  // Just begun, there is nothing to count down to: the line says what follows instead.
  const simplified = env.levelOfDetail === 'simplified';
  const small = family === 'systemSmall';
  const countdown = (textStyle: Style, color = brass) => {
    if (arrived && hero.then && !simplified) return caption(hero.then, textStyle);
    if (target == null || simplified || env.isLuminanceReduced) return null;
    // Not `fit`: some iOS versions draw live text in a widget at its smallest allowed size,
    // whatever room there is. No .textVariant either: with it the line lost its font and colour.
    const left = (
      <Text countsDown minutePrecision={minutePrecision} timerInterval={{ lower: new Date(previous != null && previous < target ? previous : target - 172_800_000), upper: new Date(target) }}
        modifiers={[environment('locale', 'sv_SE'), font({ textStyle, weight: 'medium' }), tabular, foregroundStyle(color), lineLimit(1), minimumScaleFactor(0.75),
          ...(small ? [dynamicTypeSize({ max: 'large' })] : [])]} />
    );
    // »11 timmar, 42 minuter« is as wide as the small widget. With »om« before it, or at a
    // larger text size, it is cut on every iPhone.
    return small ? left : (
      <HStack spacing={3} alignment="firstTextBaseline">
        <Text modifiers={[font({ textStyle, weight: 'medium' }), foregroundStyle(color)]}>om</Text>
        {left}
      </HStack>
    );
  };
  // The headline as one phrase, for the surfaces with a single line and for VoiceOver.
  const phrase = hero ? `${arrived ? hero.label + ' ' : ''}${hero.title}${hero.day ? ' ' + hero.day : ''}` : '';
  if (family === 'accessoryInline') {
    return <Text modifiers={[tabular, link]}>{hero ? `${phrase} ${hero.time}` : `Bönetider · ${emptyLabel}`}</Text>;
  }
  if (family === 'accessoryCircular') {
    return (
      <ZStack modifiers={accessory}>
        <AccessoryWidgetBackground />
        {/* A timed ProgressView supplies a second time label behind this stack. */}
        {hero ? (
          <VStack spacing={0} modifiers={[padding({ horizontal: 6 }), accessibilityElement('ignore'),
            accessibilityLabel(`${phrase} klockan ${hero.time}`)]}>
            {clock(hero.kind === 'fajrEnd' ? 'Fajr slut' : hero.title, 10)}
            {clock(hero.time, 14)}
          </VStack>
        ) : (
          <VStack spacing={0} modifiers={[accessibilityElement('combine')]}>
            {clock(rows.length ? 'Ingen' : 'Öppna', 11)}
            {clock(rows.length ? 'tid' : 'appen', 11)}
          </VStack>
        )}
      </ZStack>
    );
  }
  if (family === 'accessoryRectangular') {
    if (env.configuration?.detail === 'times' && prayers.length === 5) {
      const line = (row: (typeof prayers)[number]) => (
        <HStack key={row.key} spacing={4} modifiers={[accessibilityElement('combine')]}>
          {clock(row.arabic, 'caption', row.isNext ? 'bold' : 'regular', row.isNext ? ink : muted)}
          <Spacer minLength={0} />
          {clock(row.time, 'caption', row.isNext ? 'bold' : 'medium', row.isNext ? ink : muted)}
        </HStack>
      );
      return (
        <HStack alignment="top" spacing={10} modifiers={accessory}>
          <VStack spacing={2}>{prayers.slice(0, 3).map(line)}</VStack>
          <VStack alignment="leading" spacing={2}>
            {prayers.slice(3).map(line)}
            {hero?.day ? caption(hero.day, 'caption') : null}
          </VStack>
        </HStack>
      );
    }
    // Three lines at most: the prayer after this one gives way to a label.
    return (
      <VStack alignment="leading" spacing={2} modifiers={accessory}>
        {hero?.label || !hero ? caption(hero?.label ?? (p.status === 'zone' ? 'Ny tidszon' : 'Bönetider'), 'caption') : null}
        {hero ? clock(`${hero.title}  ${hero.time}`, 'headline') : caption(emptyLabel, 'caption')}
        {countdown('caption', muted)}
        {hero?.then && !hero.label && !simplified ? caption(hero.then, 'caption') : null}
      </VStack>
    );
  }
  if (!rows.length) {
    return (
      <VStack alignment="leading" spacing={6} modifiers={root}>
        {clock('Bönetider', 19)}
        <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle(muted)]}>
          {p.status === 'zone' ? 'Ny tidszon. Öppna appen för rätt tider.'
            : p.status === 'expired' ? 'Bönetiderna behöver uppdateras. Öppna appen.' : 'Öppna appen för att läsa in bönetider.'}
        </Text>
      </VStack>
    );
  }
  if (simplified) {
    return (
      <VStack alignment="leading" spacing={3} modifiers={root}>
        {hero?.label ? caption(hero.label, 'footnote') : null}
        {clock(hero?.title ?? 'Ingen kommande tid', 25)}
        {hero ? clock(hero.time, 44) : null}
      </VStack>
    );
  }
  const large = family === 'systemLarge';
  const location = detail === 'times' || detail === 'hijri' ? '' : p.location;
  const hijri = detail === 'times' || detail === 'city' ? '' : p.hijri;
  // Which day a time falls on matters more than the date.
  const note = small ? '' : p.note;
  const context = location || hijri || note ? (
    <HStack spacing={6}>
      {/* A city can have any length, and must not shrink out of sight. */}
      {location ? caption(location, 'caption2', [lineLimit(1), truncationMode('tail')]) : null}
      {location ? <Spacer /> : null}
      {note ? caption(note) : hijri && (!small || !location) ? small ? caption(hijri) : (
        <Link destination={base + '?shortcut=manen'}>{caption(hijri)}</Link>
      ) : null}
    </HStack>
  ) : null;
  const altitude = p.solar?.altitude ?? 0;
  // The hour angle moves the disc from morning left to evening right.
  // Project onto a fixed miniature horizon and keep the halo inside the tile.
  const size = small ? 17 : large ? 34 : 24;
  const horizonWidth = small ? 44 : size * 2;
  const night = altitude < -12;
  const x = size * 0.48 * Math.sin((p.solar?.hourAngle ?? (gallery ? 90 : 0)) * Math.PI / 180);
  const y = -size * 0.55 * Math.max(-0.65, Math.min(1, altitude / 48));
  const diameter = size * (night ? 0.2 : 0.68);
  const glow = size * (night ? 0.48 : 0.76);
  const star = (dx: number, dy: number, d: number, alpha: string) => (
    <Circle modifiers={[frame({ width: d, height: d }), foregroundStyle((colors?.[2] ?? ink) + alpha), offset({ x: dx, y: dy })]} />
  );
  const sun = quiet || !colors ? null : (
    <ZStack modifiers={[frame({ width: horizonWidth, height: size * 1.65 }), accessibilityLabel(`Solens läge, ${p.sky?.label}`)]}>
      <Circle modifiers={[frame({ width: glow * 2, height: glow * 2 }), foregroundStyle({
        type: 'radialGradient', colors: [colors[2] + '72', colors[2] + '00'],
        center: { x: 0.5, y: 0.5 }, startRadius: 0, endRadius: glow,
      }), offset({ x, y })]} />
      <Circle modifiers={[frame({ width: diameter, height: diameter }), foregroundStyle(colors[2]), offset({ x, y })]} />
      <Rectangle modifiers={[frame({ width: horizonWidth, height: 1 }), foregroundStyle({
        type: 'linearGradient', colors: [colors[2] + '20', colors[2], colors[2] + '20'],
        startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 0 },
      })]} />
      {small && night ? star(-17, -6, 1.3, '96') : null}
      {small && night ? star(-9, -11, 2, 'f0') : null}
      {small && night ? star(-2, -7, 1.1, 'aa') : null}
      {small && night ? star(9, -13, 1.3, '96') : null}
      {small && night ? star(15, -8, 1.7, 'dc') : null}
      {Math.abs(altitude) < 6 ? (
        <VStack spacing={small ? 1 : 2} modifiers={[offset({ x, y: size * 0.23 })]}>
          <Rectangle modifiers={[frame({ width: size * 0.55, height: 1 }), foregroundStyle(colors[1])]} />
          <Rectangle modifiers={[frame({ width: size * 0.32, height: 1 }), foregroundStyle(colors[1])]} />
        </VStack>
      ) : null}
    </ZStack>
  );
  if (small) {
    // StandBy is read from across a room: a larger name and time, and nothing that isn't news.
    return (
      <VStack alignment="leading" spacing={1} modifiers={root}>
        {hero?.label ? caption(hero.label) : null}
        <Spacer minLength={0} />
        <HStack spacing={2}>
          {clock(hero?.title ?? 'Ingen tid', bare ? 24 : 19)}
          <Spacer minLength={0} />
          {sun}
        </HStack>
        {hero ? clock(hero.time, bare ? 46 : 38) : null}
        {countdown('subheadline')}
        <Spacer minLength={0} />
        {bare ? null : context}
      </VStack>
    );
  }

  // Now: a filled ground. Next: brass and bold. The same on Android and in the app's preview.
  const cell = (row: WidgetPayload['rows'][number]) => {
    const spoken = row.isCurrent ? `pågår nu, började ${row.time}`
      : `${row.isNext ? 'nästa bön, ' : ''}${row.time.length === 5 ? 'klockan ' + row.time : 'ingen beräknad tid'}`;
    const color = row.isNext ? brass : row.isCurrent ? ink : muted;
    const weight = row.isNext ? 'bold' : row.isCurrent ? 'semibold' : 'regular';
    const modifiers = [
      frame({ maxWidth: 1000 }), padding({ vertical: large ? 4 : 3, horizontal: large ? 7 : 0 }),
      background(row.isCurrent ? fill : '#00000000'), cornerRadius(7),
      accessibilityElement('ignore'),
      accessibilityLabel(`${row.arabic}, ${spoken}`),
    ];
    const title = clock(row.arabic, large ? 'subheadline' : 'caption2', weight, color);
    const time = clock(row.time, large ? 'callout' : 'footnote', row.isNext ? 'bold' : row.isCurrent ? 'semibold' : 'medium', row.isNext ? brass : ink);
    return large
      ? <HStack key={row.key} modifiers={modifiers}>{title}<Spacer />{time}</HStack>
      : <VStack key={row.key} spacing={2} modifiers={modifiers}>{title}{time}</VStack>;
  };
  const sunrise = hero?.kind === 'fajrEnd' ? null : rows.find(row => row.isMarker && row.time.length === 5);
  const tomorrowDawn = p.tomorrowFajr?.length === 5 ? p.tomorrowFajr : null;
  return (
    <VStack alignment="leading" spacing={large ? 6 : 4} modifiers={root}>
      {context}
      <HStack spacing={5} alignment="center">
        <VStack alignment="leading" spacing={1}>
          {hero?.label ? caption(hero.label, large ? 'footnote' : 'caption2') : null}
          {clock(hero ? `${hero.title}  ${hero.time}` : 'Ingen kommande tid', large ? 31 : 26)}
          {countdown(large ? 'body' : 'subheadline')}
        </VStack>
        <Spacer />
        {sun}
      </HStack>
      <Divider />
      {large ? (
        <VStack spacing={1}>{prayers.map(cell)}</VStack>
      ) : (
        <HStack spacing={2}>{prayers.map(cell)}</HStack>
      )}
      {large ? (
        <>
          {sunrise || tomorrowDawn ? (
            <HStack spacing={5}>
              {sunrise ? caption('Soluppgång ' + sunrise.time) : null}
              <Spacer minLength={0} />
              {tomorrowDawn ? (
                <HStack spacing={3}>{caption('Fajr i morgon')}{clock(tomorrowDawn, 'caption')}</HStack>
              ) : null}
            </HStack>
          ) : null}
          <Spacer />
          <Divider />
          <HStack>
            <Link destination={base + '?shortcut=qibla'}>{clock('Qibla', 'subheadline')}</Link>
            <Spacer />
            <Link destination={base + '?shortcut=calendar'}>{clock('Kalender', 'subheadline')}</Link>
          </HStack>
        </>
      ) : null}
    </VStack>
  );
}

export default createWidget<WidgetPayload, Configuration>('PrayerTimesWidget', PrayerTimesWidgetLayout);
