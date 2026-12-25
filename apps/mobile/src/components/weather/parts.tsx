// The small pieces every weather surface shares: the tinted glyph, the mark the dock
// prints beside a prayer, and the words a screen reader gets for one forecast.
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import type { PrayerKey } from '@/lib/prayer-times';
import { compassPoint, spokenWind } from '@/lib/weather/derive';
import { degrees, spoken, type Weather } from '@/lib/weather/forecast';
import { mono, space, type } from '@/theme/tokens';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { weatherInk } from '@/theme/weather';

/** One prayer at its instant. */
export type Slot = { key: PrayerKey; at: number };

const NBSP = '\u00a0';
const SUNLIT: readonly IconName[] = ['sunny', 'cloudDay', 'showersDay'];
const WET: readonly IconName[] = ['rain', 'drizzle', 'heavyRain', 'showersNight', 'storm', 'snow', 'heavySnow', 'sleet'];

/** The colour a weather glyph is drawn in: the Sun's, the water's, or a cloud's. */
function useGlyphTone(icon: IconName) {
  const tones = weatherInk[useActiveScheme()];
  return SUNLIT.includes(icon) ? tones.sun : WET.includes(icon) ? tones.wet : tones.cloud;
}

export function WeatherSymbol({ icon, size }: { icon: IconName; size: number }) {
  const color = useGlyphTone(icon);
  return <Icon name={icon} color={color} size={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}

export const risk = (w: Pick<Weather, 'probability'>) => (w.probability === undefined ? '–' : w.probability + NBSP + '%');
export const amount = (w: Weather) => (w.amount ? String(w.amount).replace('.', ',') + NBSP + 'mm/h' : '');
export const speed = (n: number) => n + NBSP + 'm/s';
/** "SV 6 (11) m/s" — where it blows from, how hard, and in brackets the gusts when they are
 *  given, the way SMHI writes it. A calm has no direction. */
export const windText = (w: Weather, gust?: number) => (w.wind === undefined ? ''
  : (w.wind > 0 && w.direction !== undefined ? compassPoint(w.direction) + ' ' : '')
    + (gust === undefined ? speed(w.wind) : `${w.wind}${NBSP}(${gust})${NBSP}m/s`));

/** One forecast, as a sentence for a screen reader. */
export function describe(w: Weather) {
  return [
    spoken(w),
    w.probability !== undefined && w.probability + ' procents risk för nederbörd',
    w.amount ? String(w.amount).replace('.', ',') + ' millimeter i timmen' : '',
    w.wind !== undefined && (w.wind > 0 && w.direction !== undefined ? spokenWind(w.direction) : 'vind') + ' ' + w.wind + ' meter per sekund',
    w.gust !== undefined && 'byar ' + w.gust,
  ].filter(Boolean).join(', ');
}

/** The dock's mark beside a prayer: a quiet glyph and the temperature. */
export function WeatherMark({ weather, compact }: { weather: Weather; compact?: boolean }) {
  const c = useColors();
  const { fontScale } = useWindowDimensions();
  return (
    <View accessible accessibilityLabel={spoken(weather)} style={styles.mark}>
      <Icon name={weather.icon} size={compact ? 16 : 19} color={c.inkMuted} />
      <Text style={[type.caption, mono, { color: c.inkMuted },
        !compact && { minWidth: 35 * fontScale, textAlign: 'right' }]}>
        {degrees(weather)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});

/**
 * True when the reader's text is too large for a row to hold a name beside its figures.
 * Each card then gives the name a line of its own instead of cutting it short: at twice the
 * size a row that kept one line printed "Maghr…", "Sö…" and "Vit…".
 */
export function useLargeText(): boolean {
  const { width, fontScale } = useWindowDimensions();
  return Math.min(width, 600) / fontScale < 330;
}
