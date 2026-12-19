// Expo serializes just this function. Keep runtime helpers inside it.
import {
  AccessoryWidgetBackground, Circle, Divider, HStack, Link, Rectangle,
  Spacer, Text, VStack, ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityElement, accessibilityLabel, background, containerBackground, cornerRadius, environment, font, foregroundStyle,
  frame, lineLimit, minimumScaleFactor, monospacedDigit, offset, padding,
  truncationMode, widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetPayload } from '@/widget/payload';

type Configuration = { detail: 'automatic' | 'city' | 'hijri' | 'times' };

function PrayerTimesWidgetLayout(rawPayload: WidgetPayload, env: WidgetEnvironment<Configuration>) {
  'widget';

  // Only the gallery snapshot provider supplies this flag. Never put examples in a timeline.
  const gallery = (rawPayload as { gallery?: boolean } | null)?.gallery;
  const p: Partial<WidgetPayload> = gallery ? {
    location: 'Stockholm', nextArabic: 'Maghrib', nextTime: '18:42', tomorrowFajr: '04:51',
    sky: { label: 'Solnedgång', light: ['#f5bc9b', '#ffefce', '#d75728'], dark: ['#40273d', '#613628', '#ffcf7e'] },
    rows: ['Fajr', 'Ẓuhr', 'ʿAṣr', 'Maghrib', 'ʿIshāʾ'].map((arabic, i) => ({
      arabic, key: (['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const)[i]!,
      time: ['04:49', '12:32', '15:39', '18:42', '20:14'][i]!,
      swedish: '', isMarker: false, isNext: i === 3, isCurrent: i === 2,
    })),
  } : rawPayload ?? {};
  const family = env.widgetFamily;
  const detail = env.configuration?.detail ?? 'automatic';
  const dark = p.theme === 'dark' || (p.theme !== 'light' && env.colorScheme === 'dark');
  const mono = env.widgetRenderingMode === 'accented' || env.widgetRenderingMode === 'vibrant';
  const quiet = mono || env.isLuminanceReduced;
  const colors = p.sky?.[dark ? 'dark' : 'light'];
  const ink = mono ? '#ffffff' : dark ? '#fff5e3' : '#191821';
  const muted = mono ? '#ffffffcc' : dark ? '#e5dfdf' : '#403743';
  const brass = mono ? ink : dark ? '#ffda92' : '#633b13';
  const tint = mono ? '#ffffff26' : dark ? '#ffffff19' : '#ffffff66';
  const rows = Array.isArray(p.rows) ? p.rows : [];
  const prayers = rows.filter(row => !row.isMarker);
  // A Smart Stack can promote the widget before sunrise. Match the dock's
  // deadline while keeping the five prayer rows and their highlight intact.
  const home = family === 'systemSmall' || family === 'systemMedium' || family === 'systemLarge';
  const dawn = home && p.fajrEndTime && typeof p.fajrEndMs === 'number' && Number.isFinite(p.fajrEndMs)
    ? { at: p.fajrEndMs, time: p.fajrEndTime } : null;
  const marker = !!dawn || p.nextKey === 'sunrise' || rows.some(row => row.isNext && row.isMarker);
  const name = marker ? 'Fajr slutar' : p.nextArabic || '';
  const time = dawn?.time || p.nextTime || '–';
  const target = dawn?.at ?? (name && typeof p.nextAtMs === 'number' && Number.isFinite(p.nextAtMs) ? p.nextAtMs : null);
  const emptyLabel = rows.length ? 'Ingen tid' : 'Öppna appen';
  const previous = p.previousAtMs;
  const nextLabel = marker ? 'Soluppgång' : p.nextIsTomorrow ? 'I morgon' : 'Nästa bön';
  const base = 'islamse:///widget/prayer-times';
  const currentTarget = prayers.find(row => row.isNext && row.time.length === 5);
  const link = widgetURL(!marker && currentTarget && p.prayerDate ? `${base}?preview=${p.prayerDate}/${currentTarget.key}` : base);
  const root = [containerBackground(quiet || !colors
    ? mono ? '#00000000' : dark ? '#161a26' : '#f6f3ed'
    : { type: 'linearGradient', colors: [colors[0], colors[1]], startPoint: { x: 0, y: 0 }, endPoint: { x: 0, y: 1 } },
  'widget'), link];
  const accessory = [containerBackground('#00000000', 'widget'), link];
  const fit = [lineLimit(1), minimumScaleFactor(0.75)];
  const tabular = monospacedDigit();
  const caption = (value: string, size = 11) => (
    <Text modifiers={[font({ size }), foregroundStyle(muted), lineLimit(1), truncationMode('tail')]}>{value}</Text>
  );
  const clock = (value: string, size: number) => (
    <Text modifiers={[font({ size, weight: 'semibold' }), tabular, foregroundStyle(ink), ...fit]}>{value}</Text>
  );
  // WidgetKit supplies the final-minute entry. Keep the timer native so
  // switching precision never requires a JavaScript clock or an app wake-up.
  const minutePrecision = !p.showSeconds;
  const countdown = (size: number) => target == null ? null : (
    <Text countsDown minutePrecision={minutePrecision} timerInterval={{ lower: new Date(previous != null && previous < target ? previous : target - 172_800_000), upper: new Date(target) }}
      modifiers={[environment('locale', 'sv_SE'), font({ size, weight: 'medium' }), tabular, foregroundStyle(brass), ...fit]} />
  );
  const day = p.nextIsTomorrow ? ' i morgon' : '';
  if (family === 'accessoryInline') {
    return <Text modifiers={[tabular, link]}>{name ? `${name}${day} ${time}` : `Bönetider · ${emptyLabel}`}</Text>;
  }
  if (family === 'accessoryCircular') {
    return (
      <ZStack modifiers={accessory}>
        <AccessoryWidgetBackground />
        {/* A timed ProgressView supplies a second time label behind this stack. */}
        {name ? (
          <VStack spacing={0} modifiers={[padding({ horizontal: 6 }), accessibilityElement('ignore'),
            accessibilityLabel(`${name}${day} klockan ${time}`)]}>
            {clock(marker ? 'Fajr slut' : name, 10)}
            {clock(time, 14)}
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
    return (
      <VStack alignment="leading" spacing={2} modifiers={accessory}>
        {caption(name ? nextLabel : 'Bönetider')}
        {name ? clock(`${name}  ${time}`, 16) : caption(emptyLabel)}
        {target != null && env.levelOfDetail !== 'simplified' && !env.isLuminanceReduced ? (
          <HStack spacing={3} alignment="firstTextBaseline">
            {caption('om', 12)}
            {countdown(12)}
          </HStack>
        ) : null}
      </VStack>
    );
  }
  if (!rows.length) {
    return (
      <VStack alignment="leading" spacing={6} modifiers={root}>
        {clock('Bönetider', 19)}
        <Text modifiers={[font({ size: 13 }), foregroundStyle(muted)]}>
          {p.status === 'expired' ? 'Bönetiderna behöver uppdateras. Öppna appen.' : 'Öppna appen för att läsa in bönetider.'}
        </Text>
      </VStack>
    );
  }
  if (env.levelOfDetail === 'simplified') {
    return (
      <VStack alignment="leading" spacing={3} modifiers={root}>
        {caption(nextLabel, 13)}
        {clock(name || 'Ingen kommande tid', 25)}
        {clock(time, 44)}
      </VStack>
    );
  }
  const small = family === 'systemSmall';
  const large = family === 'systemLarge';
  const location = detail === 'times' || detail === 'hijri' ? '' : p.location;
  const hijri = detail === 'times' || detail === 'city' ? '' : p.hijri;
  const context = location || hijri ? (
    <HStack spacing={6}>
      {location ? caption(location) : null}
      {location ? <Spacer /> : null}
      {hijri && (!small || !location) ? small ? caption(hijri) : (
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
    return (
      <VStack alignment="leading" spacing={1} modifiers={root}>
        {marker || p.nextIsTomorrow ? caption(nextLabel) : null}
        <Spacer minLength={0} />
        <HStack spacing={2}>
          {clock(name || 'Ingen tid', 19)}
          <Spacer minLength={0} />
          {sun}
        </HStack>
        {name ? clock(time, 38) : null}
        {env.isLuminanceReduced ? null : countdown(14)}
        <Spacer minLength={0} />
        {context}
      </VStack>
    );
  }

  const cell = (row: WidgetPayload['rows'][number]) => {
    const label = row.isCurrent ? 'pågående bön' : row.isNext ? 'nästa bön' : '';
    const modifiers = [
      frame({ maxWidth: 1000 }), padding({ vertical: large ? 4 : 3, horizontal: large ? 7 : 0 }),
      background(row.isCurrent ? tint : '#00000000'), cornerRadius(7),
    ];
    const title = (
      <Text modifiers={[font({ size: large ? 15 : 11, weight: label ? 'semibold' : 'regular' }),
        foregroundStyle(row.isNext ? brass : muted),
        accessibilityLabel(label ? `${row.arabic}, ${label}` : row.arabic), ...fit]}>
        {row.isNext ? '• ' + row.arabic : row.arabic}
      </Text>
    );
    const content = large ? (
      <HStack key={row.key} modifiers={modifiers}>{title}<Spacer />{clock(row.time, 16)}</HStack>
    ) : (
      <VStack key={row.key} spacing={2} modifiers={modifiers}>{title}{clock(row.time, 14)}</VStack>
    );
    return p.prayerDate && row.time.length === 5
      ? <Link key={row.key} destination={`${base}?preview=${p.prayerDate}/${row.key}`}>{content}</Link>
      : content;
  };
  const sunrise = rows.find(row => row.isMarker && row.time.length === 5 && !marker);
  const tomorrowDawn = p.tomorrowFajr?.length === 5 && !(p.nextIsTomorrow && p.nextKey === 'fajr') ? p.tomorrowFajr : null;
  return (
    <VStack alignment="leading" spacing={large ? 6 : 4} modifiers={root}>
      {context}
      <HStack spacing={5} alignment="center">
        <VStack alignment="leading" spacing={1}>
          {p.nextIsTomorrow || large ? caption(nextLabel) : null}
          {clock(name ? `${name}  ${time}` : 'Ingen kommande tid', large ? 31 : 26)}
          {countdown(large ? 17 : 14)}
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
                <HStack spacing={3}>{caption('Fajr i morgon')}{clock(tomorrowDawn, 12)}</HStack>
              ) : null}
            </HStack>
          ) : null}
          <Spacer />
          <Divider />
          <HStack>
            <Link destination={base + '?shortcut=qibla'}>{clock('Qibla', 15)}</Link>
            <Spacer />
            <Link destination={base + '?shortcut=calendar'}>{clock('Kalender', 15)}</Link>
          </HStack>
        </>
      ) : null}
    </VStack>
  );
}

export default createWidget<WidgetPayload, Configuration>('PrayerTimesWidget', PrayerTimesWidgetLayout);
