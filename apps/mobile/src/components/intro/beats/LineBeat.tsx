// Beat two: the line.
//
// The one thing a new reader has to learn is what the lines on the map are, and this beat
// teaches it with a single event: their own next prayer reaching their own town. The map
// plays the last minutes before it (see useArrivalRehearsal) and the clock on the map's own
// label counts with the line. Nothing here moves meanwhile: this surface holds what is true
// the whole time (the sentence, the prayer's time, how long until then), so the eye stays on
// the map and the time of the preview is never taken for the time of day.
//
// The surface stays low. The map is the picture, and this is its caption.
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Button } from '@/components/ui/Button';
import { prayerCountdown, prayerDayLabel } from '@/lib/prayer-summary';
import { formatTime, type NextPrayer, PRAYER_LABELS } from '@/lib/prayer-times';
import { mono, motion, space, type } from '@/theme/tokens';
import { useColors } from '@/theme/useColors';

import { BeatNote, BeatTitle } from '../parts';
import type { ArrivalRehearsal } from '../useArrivalRehearsal';

const ARRIVAL_HOLD_MS = 600;

export function LineBeat({ prayer, town, rehearsal, drawn, now, todayStart, method, note, onMethod, onNext }: {
  prayer: NextPrayer | null;
  /** The town's name, or null when the reader's position has no Swedish name (abroad). */
  town: string | null;
  rehearsal: ArrivalRehearsal;
  /** The map is drawing this prayer's line. False where it cannot (far north in midwinter
   *  or midsummer, abroad, a map that would not load): the time is right all the same. */
  drawn: boolean;
  /** The real now, for the countdown. */
  now: number;
  todayStart: number;
  /** The calculation method's short name. */
  method: string;
  /** Why a tap did nothing (the choice could not be saved), said where the reader is looking. */
  note?: string;
  onMethod: () => void;
  onNext: () => void;
}) {
  const c = useColors();
  const name = prayer ? PRAYER_LABELS[prayer.key] : null;
  const time = prayer ? formatTime(new Date(prayer.at)) : '–';
  const day = prayer ? prayerDayLabel(prayer.at, todayStart) : null;
  const countdown = prayer ? prayerCountdown(prayer.at - now).text : null;
  const where = town ?? 'din plats';
  const shown = drawn && !!name;

  return (
    <View style={styles.beat}>
      {/* The lesson, in the serif voice every beat's title is set in. */}
      <BeatTitle compact>
        {shown
          // The verb stays with its prayer when the line turns.
          ? `När linjen når ${where} börjar\u00a0${serifName(name)}.`
          : 'Varje linje på kartan är en bön. När den når din ort börjar bönen.'}
      </BeatTitle>

      <View
        accessible
        accessibilityLabel={prayer && name
          ? `Nästa bön${day ? ' ' + day : ''}: ${name}${town ? ' i ' + town : ''}, klockan ${time}, ${countdown}.`
          : 'Ingen beräknad bönetid.'}
        style={styles.reading}
      >
        <Text style={[styles.clock, mono, { color: c.ink }]}>{time}</Text>
        {/* Where the sentence above could not name the prayer (no line to show), this does. */}
        <Text style={[type.callout, styles.until, { color: c.highlightText }]}>
          {[!shown && (name ?? 'Ingen beräknad tid'), day, countdown].filter(Boolean).join(' · ')}
        </Text>
      </View>

      <View style={styles.links}>
        <Button tone="quiet" label={`Beräkningsmetod: ${method}`} trailingIcon="chevronRight" onPress={onMethod}
          accessibilityHint="Öppnar valet av beräkningsmetod" />
        {/* The arrival is held for a moment before anything is offered about it. */}
        {drawn && rehearsal.moves && rehearsal.phase === 'arrived' && (
          <Animated.View entering={FadeIn.duration(motion.base).delay(ARRIVAL_HOLD_MS)}>
            <Button tone="plain" icon="replay" label="Visa igen" onPress={rehearsal.replay} />
          </Animated.View>
        )}
      </View>

      {!!note && <BeatNote live tone="ink">{note}</BeatNote>}
      <Button label="Fortsätt" onPress={onNext} />
    </View>
  );
}

/** Literata has no ʿayn and no hamza (the two half rings of ʿAṣr and ʿIshāʾ), and a glyph
 *  borrowed from the system face leaves a gap in a serif line. The turned commas are the
 *  same transliteration in the letters the face does have. */
function serifName(name: string) {
  return name.replace(/\u02bf/g, '\u2018').replace(/\u02be/g, '\u2019');
}

const styles = StyleSheet.create({
  beat: { gap: space.md },
  reading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.md },
  // The beat's one display numeral. Off the type scale like the qibla's bearing: a size used
  // once is a drawing, not a tier.
  clock: { fontSize: 44, lineHeight: 50, fontWeight: '600', letterSpacing: -1.2 },
  until: { flexShrink: 1 },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.lg, marginVertical: -space.xs, marginLeft: -space.xs },
});
