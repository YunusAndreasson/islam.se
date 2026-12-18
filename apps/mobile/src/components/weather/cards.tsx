// The smaller cards of the weather screen: the readings under the scene, the walk to the
// next prayer, the crescent evening's sky, and what is said when the weather turns.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import type { HilalWatch } from '@/lib/moon/hilal-watch';
import { formatTime, PRAYER_LABELS } from '@/lib/prayer-times';
import { prayerTextColorFor } from '@/lib/solar/palette';
import type { Dhikr } from '@/lib/weather/adhkar';
import { degrees, type Weather } from '@/lib/weather/forecast';
import type { HilalSky } from '@/lib/weather/hilal-sky';
import { spokenWind } from '@/lib/weather/derive';
import { addZoneDays, startOfZoneDay } from '@/lib/zone-time';
import { mono, radius, space, type } from '@/theme/tokens';
import { touchTarget } from '@/theme/touch';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { weatherInk } from '@/theme/weather';

import { amount, describe, risk, type Slot, useLargeText, WeatherSymbol, windText } from './parts';

const NBSP = '\u00a0';

/**
 * Wind and precipitation at the cursor.
 *
 * ⚠️ BOTH CELLS ARE ALWAYS THERE, ONE LINE EACH. The reader drags a cursor through the day
 * with this card under their thumb's path: a cell that came and went with the rain, or a
 * second line that appeared with the gusts, moved everything below it on every hour.
 */
export function Readings({ weather: w }: { weather: Weather }) {
  const c = useColors();
  const { wet } = weatherInk[useActiveScheme()];
  const aimed = !!w.wind && w.direction !== undefined;
  const gusty = w.gust !== undefined && w.wind !== undefined && w.gust >= w.wind + 3;
  // At large text the two cells stand one above the other. Still both, still a line each.
  const large = useLargeText();
  return (
    <View style={[styles.readings, large && styles.readingsLarge, { backgroundColor: c.surface }]}>
      <View style={styles.reading} accessible accessibilityLabel={w.wind === undefined ? 'Vind, uppgift saknas' : [
        aimed ? spokenWind(w.direction!) : 'Vind', w.wind + ' meter per sekund', gusty && 'byar ' + w.gust,
      ].filter(Boolean).join(', ')}>
        <Text style={[type.micro, styles.caps, { color: c.inkFaint }]}>Vind</Text>
        <View style={styles.value}>
          {aimed
            // The arrow flies WITH the wind: a south-westerly points to the north-east.
            ? <Icon name="windArrow" size={16} color={c.inkMuted} style={{ transform: [{ rotate: w.direction! + 180 + 'deg' }] }} />
            : <Icon name="wind" size={16} color={c.inkMuted} />}
          <Text numberOfLines={1} style={[type.bodyStrong, mono, styles.figure, { color: c.ink }]}>
            {windText(w) || '–'}{gusty && <Text style={[type.caption, { color: c.inkMuted }]}>{'  '}byar{NBSP}{w.gust}</Text>}
          </Text>
        </View>
      </View>
      <View style={[large ? styles.ruleLarge : styles.rule, { backgroundColor: c.hairline }]} />
      <View style={styles.reading} accessible accessibilityLabel={[
        'Nederbörd', w.probability === undefined ? 'uppgift saknas' : w.probability + ' procents risk',
        w.amount ? String(w.amount).replace('.', ',') + ' millimeter i timmen' : '',
      ].filter(Boolean).join(', ')}>
        <Text style={[type.micro, styles.caps, { color: c.inkFaint }]}>Nederbörd</Text>
        <View style={styles.value}>
          <Icon name="precipitation" size={16} color={w.probability ? wet : c.inkFaint} />
          <Text numberOfLines={1} style={[type.bodyStrong, mono, styles.figure, { color: c.ink }]}>
            {risk(w)}{!!w.amount && <Text style={[type.caption, { color: c.inkMuted }]}>{'  '}{amount(w)}</Text>}
          </Text>
        </View>
      </View>
    </View>
  );
}

type WalkProps = {
  prayer: Slot;
  /** When the reader sets out: half an hour before, or now if the prayer is nearer. */
  from: number;
  weather: Weather;
  verdict?: string;
  jumuah: boolean;
};

/** The half hour before a prayer: what the way there will be like. */
export function WalkCard({ prayer, from, weather, verdict, jumuah }: WalkProps) {
  const c = useColors();
  const scheme = useActiveScheme();
  const name = PRAYER_LABELS[prayer.key];
  const span = formatTime(new Date(from)) + '–' + formatTime(new Date(prayer.at));
  return (
    <View style={[styles.card, styles.walk, { backgroundColor: c.surface }]} accessible
      accessibilityLabel={['Inför ' + name, jumuah && 'Jumuʿah', span.replace('–', ' till '), verdict, describe(weather)].filter(Boolean).join(', ')}>
      <View style={styles.walkText}>
        <View style={styles.walkTitle}>
          <Text style={[type.bodyStrong, { color: c.ink }]}>
            Inför <Text style={{ color: prayerTextColorFor(prayer.key, scheme) }}>{name}</Text>
          </Text>
          <Text style={[type.footnote, mono, { color: c.inkMuted }]}>{span}</Text>
          {jumuah && <Text style={[type.caption, { color: c.highlightText }]}>Jumuʿah</Text>}
        </View>
        {verdict && <Text style={[type.callout, { color: c.inkMuted }]}>{verdict}</Text>}
      </View>
      <WeatherSymbol icon={weather.icon} size={28} />
      <Text style={[type.headline, mono, { color: c.ink }]}>{degrees(weather)}</Text>
    </View>
  );
}

/** The cloud forecast for the evening a new moon is looked for. Opens the Moon screen. */
export function HilalSkyRow({ watch, sky, now }: { watch: HilalWatch; sky: HilalSky; now: number }) {
  const c = useColors();
  const router = useRouter();
  const today = startOfZoneDay(now);
  const evening = startOfZoneDay(sky.at);
  const when = evening === today ? 'i kväll' : evening === addZoneDays(today, 1) ? 'i morgon kväll' : 'om två kvällar';
  // The first evening of a month already begun is a check, not a search.
  const title = (watch.when === 'coming' ? 'Nymånen söks ' : 'Nymånen kan ses ') + when;
  const detail = formatTime(new Date(sky.at)) + ' · ' + sky.sky + ' väntas';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title + ', ' + detail.replace(' · ', ', ')}
      accessibilityHint="Öppnar Månen" onPress={() => router.push('/manen')}
      style={({ pressed }) => [styles.card, styles.linked, { backgroundColor: pressed ? c.paperSunken : c.highlightSoft }]}>
      <Icon name="clearNight" size={22} color={c.highlightText} />
      <View style={styles.walkText}>
        <Text style={[type.bodyStrong, { color: c.ink }]}>{title}</Text>
        <Text style={[type.footnote, mono, { color: c.inkMuted }]}>{detail}</Text>
      </View>
      <Icon name="chevronRight" size={18} color={c.inkFaint} />
    </Pressable>
  );
}

/** What is said in this weather. Closed, it is one line; open, the words and their source. */
export function WeatherDua({ dhikr }: { dhikr: Dhikr }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
      accessibilityLabel={open
        ? [dhikr.occasion, dhikr.transliteration, dhikr.swedish, dhikr.attribution, dhikr.source.replace(' · ', ', ')].join('. ')
        : dhikr.occasion + '. ' + dhikr.transliteration}
      onPress={() => setOpen(!open)}
      style={({ pressed }) => [styles.card, styles.dua, { backgroundColor: pressed ? c.paperSunken : c.surface }]}>
      <View style={styles.duaHead}>
        <Text style={[type.micro, styles.caps, { color: c.inkFaint, flex: 1 }]}>{dhikr.occasion}</Text>
        <Icon name="chevronDown" size={16} color={c.inkFaint} style={open && styles.up} />
      </View>
      {open && <Text style={[type.headline, styles.arabic, { color: c.ink }]}>{dhikr.arabic}</Text>}
      <Text numberOfLines={open ? undefined : 1} style={[type.callout, styles.italic, { color: c.ink }]}>{dhikr.transliteration}</Text>
      {open && <>
        <Text style={[type.callout, { color: c.inkMuted }]}>{dhikr.swedish}</Text>
        <Text style={[type.caption, { color: c.inkFaint }]}>{dhikr.attribution}{NBSP}· {dhikr.source}</Text>
      </>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: space.lg },
  readings: { flexDirection: 'row', borderRadius: radius.xl, paddingVertical: space.md, paddingHorizontal: space.lg, gap: space.lg },
  readingsLarge: { flexDirection: 'column', gap: space.md },
  reading: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: 2 },
  figure: { flexShrink: 1 },
  rule: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
  ruleLarge: { height: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
  value: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  caps: { textTransform: 'uppercase' },
  walk: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  walkText: { flex: 1, gap: 2 },
  walkTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.sm },
  linked: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touchTarget },
  dua: { gap: space.sm, minHeight: touchTarget },
  duaHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  arabic: { writingDirection: 'rtl', textAlign: 'right', fontWeight: '400', lineHeight: 40, paddingTop: space.xs },
  italic: { fontStyle: 'italic' },
  up: { transform: [{ rotate: '180deg' }] },
});
