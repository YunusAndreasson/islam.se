// Expo serializes just this function. Keep runtime helpers inside it.
import {
  AccessoryWidgetBackground, Circle, Divider, HStack, Link, ProgressView, Rectangle,
  Spacer, Text, VStack, ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel, background, containerBackground, cornerRadius, font, foregroundStyle,
  frame, lineLimit, minimumScaleFactor, monospacedDigit, offset, padding, progressViewStyle,
  truncationMode, widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetPayload } from '@/widget/payload';

type Configuration = { detail: 'automatic' | 'city' | 'hijri' | 'times' };

function PrayerTimesWidgetLayout(rawPayload: WidgetPayload, environment: WidgetEnvironment<Configuration>) {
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
  const family = environment.widgetFamily;
  const detail = environment.configuration?.detail ?? 'automatic';
  const dark = p.theme === 'dark' || (p.theme !== 'light' && environment.colorScheme === 'dark');
  const mono = environment.widgetRenderingMode === 'accented' || environment.widgetRenderingMode === 'vibrant';
  const quiet = mono || environment.isLuminanceReduced;
  const colors = p.sky?.[dark ? 'dark' : 'light'];
  const ink = mono ? '#ffffff' : dark ? '#fff5e3' : '#191821';
  const muted = mono ? '#ffffffcc' : dark ? '#e5dfdf' : '#403743';
  const brass = mono ? ink : dark ? '#ffda92' : '#633b13';
  const tint = mono ? '#ffffff26' : dark ? '#ffffff19' : '#ffffff66';
  const rows = Array.isArray(p.rows) ? p.rows : [];
  const prayers = rows.filter(row => !row.isMarker);
  const marker = p.nextKey === 'sunrise' || rows.some(row => row.isNext && row.isMarker);
  const name = marker ? 'Fajr slutar' : p.nextArabic || '';
  const time = p.nextTime || '–';
  const target = typeof p.nextAtMs === 'number' ? p.nextAtMs : null;
  const previous = p.previousAtMs;
  const nextLabel = p.nextIsTomorrow ? 'I morgon' : marker ? 'Soluppgång' : 'Nästa bön';
  const base = 'islamse:///widget/prayer-times';
  const currentTarget = prayers.find(row => row.isNext && row.time.length === 5);
  const link = widgetURL(currentTarget && p.prayerDate ? `${base}?preview=${p.prayerDate}/${currentTarget.key}` : base);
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
  const countdown = (size: number) => target == null ? null : (
    <Text countsDown minutePrecision={!p.showSeconds} timerInterval={{ lower: new Date(previous != null && previous < target ? previous : target - 172_800_000), upper: new Date(target) }}
      modifiers={[font({ size, weight: 'medium' }), tabular, foregroundStyle(brass), ...fit]} />
  );
  if (family === 'accessoryInline') {
    return <Text modifiers={[tabular, link]}>{name ? `${name} ${time}` : 'Bönetider'}</Text>;
  }
  if (family === 'accessoryCircular') {
    return (
      <ZStack modifiers={accessory}>
        <AccessoryWidgetBackground />
        {target != null && previous != null && previous < target ? (
          <ProgressView countsDown timerInterval={{ lower: new Date(previous), upper: new Date(target) }}
            modifiers={[progressViewStyle('circular')]} />
        ) : null}
        <VStack spacing={0} modifiers={[padding({ horizontal: 5 })]}>
          {name ? clock(marker ? 'Fajr slut' : name, 10) : null}
          {clock(time, 15)}
        </VStack>
      </ZStack>
    );
  }
  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={2} modifiers={accessory}>
        {caption(name ? nextLabel : 'Bönetider')}
        {name ? clock(`${name}  ${time}`, 16) : caption('Öppna appen')}
        {countdown(12)}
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
  if (environment.levelOfDetail === 'simplified') {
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
  const y = -Math.max(-0.45, Math.min(1, altitude / 55)) * (large ? 25 : 16);
  const size = small ? 14 : large ? 34 : 24;
  const sun = quiet || !colors ? null : (
    <ZStack modifiers={[frame({ width: size * 2, height: size * 1.65 }), accessibilityLabel(`Solens läge, ${p.sky?.label}`)]}>
      <Circle modifiers={[frame({ width: size * 1.8, height: size * 1.8 }), foregroundStyle(colors[2] + '32'), offset({ y })]} />
      <Circle modifiers={[frame({ width: altitude < -12 ? 5 : size, height: altitude < -12 ? 5 : size }),
        foregroundStyle(colors[2]), offset({ y })]} />
      <Rectangle modifiers={[frame({ width: size * 2, height: 1 }), foregroundStyle(colors[2])]} />
    </ZStack>
  );
  if (small) {
    return (
      <VStack alignment="leading" spacing={1} modifiers={root}>
        {caption(nextLabel)}
        <Spacer />
        <HStack spacing={2}>
          {clock(name || 'Ingen tid', 19)}
          <Spacer />
          {sun}
        </HStack>
        {name ? clock(time, 36) : null}
        {countdown(14)}
        <Spacer />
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
  const sunrise = rows.find(row => row.isMarker);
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
          <HStack spacing={5}>
            {sunrise && !marker ? caption('Soluppgång ' + sunrise.time) : null}
            <Spacer />
            {p.nextIsTomorrow && p.nextKey === 'fajr' ? null : (
              <HStack spacing={3}>{caption('Fajr i morgon')}{clock(p.tomorrowFajr || '–', 12)}</HStack>
            )}
          </HStack>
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
