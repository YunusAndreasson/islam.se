// The rows of the open dock: the day's six times, and the night's two landmarks when the
// reader has asked for them.
import { Fragment, memo } from 'react';
import { type ColorSchemeName, Pressable, Text, View } from 'react-native';

import { WeatherMark } from '@/components/weather/parts';
import { NIGHT_LABELS, NIGHT_ORDER, NIGHT_SWEDISH_NAMES, type NightTimes } from '@/lib/night-times';
import type { PrayerSelection } from '@/lib/prayer-preview';
import { formatTime, PRAYER_LABELS, PRAYER_ORDER, type PrayerKey } from '@/lib/prayer-times';
import { prayerTextColorFor } from '@/lib/solar/palette';
import { type Forecast, spoken, type Weather } from '@/lib/weather/forecast';
import type { DockStyles } from './dock-styles';

/** One prayer on the day's list, as the dock worked it out. */
export interface ScheduleEntry {
  at: number;
  valid: boolean;
  time: string;
  /** −1 the evening before the day on view, 0 that day, 1 after its midnight. */
  side: number | null;
  /** The list passes a midnight just above this row. */
  crosses: boolean;
}

/**
 * The day's six times. Everything it takes keeps its identity from one tick of the clock to
 * the next, so an open dock counts down, and is scrubbed, without drawing a row again.
 */
export const PrayerRows = memo(function PrayerRows({
  styles, entries, nextKey, forecast, wrapWeather, scheme, visible, onSelect,
}: {
  styles: DockStyles;
  entries: Record<PrayerKey, ScheduleEntry>;
  /** The prayer that is next AND on this list, not on tomorrow's. »Sunrise« while the reader
   *  looks at Shurūq itself: that row then has the ground, and nothing is called next. */
  nextKey: PrayerKey | undefined;
  forecast?: Forecast;
  wrapWeather: boolean;
  scheme: ColorSchemeName;
  visible: boolean;
  onSelect: (selection: PrayerSelection) => void;
}) {
  return PRAYER_ORDER.map((key) => {
    const { at, valid, time, side, crosses } = entries[key];
    const day = side === 1 ? ', efter midnatt' : side === -1 ? ', kvällen innan' : '';
    return (
      <Fragment key={key}>
        {crosses ? <DayBreak styles={styles} /> : null}
        <ScheduleRow
          styles={styles}
          weather={forecast?.at(at)}
          wrapWeather={wrapWeather}
          label={PRAYER_LABELS[key]}
          time={time}
          // Shurūq closes Fajr's window; nobody prays it. It takes the same quieter ink as the
          // night landmarks, the one tier that says "not an obligation". Same rule as the
          // settings preview and the widget.
          muted={key === 'sunrise'}
          nameColor={valid ? prayerTextColorFor(key, scheme) : undefined}
          visible={visible}
          isNext={nextKey === key}
          // The brass row and the rule above a crossing are silent to a screen reader, so the
          // label says both in words.
          accessibilityLabel={`${PRAYER_LABELS[key]} ${valid ? time : 'kan inte beräknas'}${day}${nextKey === key && key !== 'sunrise' ? ', nästa bön' : ''}`}
          onSelect={valid ? () => onSelect({ key, at }) : undefined}
        />
      </Fragment>
    );
  });
});

// Rows share the parent schedule reveal, keeping their own layout and hit targets stable.
function ScheduleRow({
  weather, wrapWeather,
  styles,
  label,
  time,
  muted,
  compact,
  nameColor,
  visible,
  isNext,
  onSelect,
  accessibilityLabel,
}: {
  styles: DockStyles;
  weather?: Weather;
  wrapWeather?: boolean;
  label: string;
  time: string;
  /** Render the row in the muted ink tier: this row is not an obligation. */
  muted?: boolean;
  /** Drop the 44 dp tap-target pitch. Only for rows that are never pressable AND sit in a
   *  group of their own — the night landmarks. See listRowCompact. */
  compact?: boolean;
  /** The prayer's hue, worn by its NAME (PRAYER_TEXT_COLORS, not the raw line colour).
   *  Omitted where there is nothing to connect to: the night landmarks (no line, no pip)
   *  and a time that cannot be computed — those rows keep plain ink. */
  nameColor?: string;
  /** Open: drives touch and assistive tech only, never the mount. */
  visible: boolean;
  isNext?: boolean;
  /** Omitted = the row is not pressable. The night landmarks pass nothing (see NightGroup). */
  onSelect?: () => void;
  accessibilityLabel: string;
}) {
  // No glyph column. The label starts on the card's own leading edge, the same one the date
  // crown above and the hero below use, so the open card reads as one column of type rather
  // than a gutter of icons with the words set in from it. What the glyphs said about RANK is
  // carried by ink: brass for the next prayer, muted for the rows nobody is obliged to pray
  // (Shurūq and the night group).
  //
  // What they said about IDENTITY went with them, and that was a loss (user, 2026-09-19:
  // "now there is no natural connection"). Each glyph was tinted in its prayer's colour — the
  // colour of that prayer's line on the map, its pill, and its pip on the timeline just below
  // this list — and that tint was the list's only link to all three.
  //
  // It came back first as a dot beside the time, and that lasted one evening (user: "isn't it
  // better UI to have the prayer name colored and remove the dot?"). It is: the dot was a
  // legend swatch parked mid-row, so the reader had to tie a colour to the word beside it,
  // while the MAP had already solved this — a prayer line's pill wears the prayer's name in
  // the prayer's colour (MapMarkersOverlay). The list now says it the same way, and the row
  // loses an element instead of gaining one.
  //
  // Three voices, one each: COLOUR is identity (the name, in PRAYER_TEXT_COLORS — never the
  // raw line colour, which fails as small text); BRASS + bold + the soft ground is "next"
  // (the same brass as the collapsed countdown, and it lands on the TIME, so emphasis never
  // costs a name its identity — the rule the pills settled first); MUTED ink is "not an
  // obligation" and now lives on the time, leaving Shurūq's name its own gold.
  const line = (
    <>
      <Text
        testID="dock-row-name"
        style={[
          styles.listLabel,
          // No colour to wear (night landmarks, an uncomputable time) → the old ink tiers.
          nameColor ? { color: nameColor } : muted && styles.listLabelMuted,
          isNext && !muted && styles.nextWeight,
        ]}
      >
        {label}
      </Text>
      {weather && !wrapWeather && (
        <View style={styles.rowWeather}><WeatherMark weather={weather} /></View>
      )}
      <Text style={[styles.listTime, muted && styles.listLabelMuted, isNext && !muted && styles.nextEmphasis]}>
        {time}
      </Text>
    </>
  );

  const content = weather && wrapWeather ? (
    <View style={styles.flex}>
      <View style={styles.heroTop}>{line}</View>
      <WeatherMark weather={weather} compact />
    </View>
  ) : line;
  const description = weather ? accessibilityLabel + ', ' + spoken(weather) : accessibilityLabel;

  return (
    // In the tree only while the card is off its collapsed height (`showSchedule` in the dock).
    // accessibilityElementsHidden + no-hide-descendants is NOT enough on Android: measured on
    // API 35, the collapsed dock still exposed "Maghrib 21:01" and "ʿIshāʾ 22:02" as buttons
    // behind the closed card, so a screen reader read out a schedule that isn't on screen.
    // Unmounting is the only thing that actually prunes them. The a11y props cover the frames
    // of the drag and the spring.
    //
    // `collapsable`: those props also decide whether Android gives this View a native one. Left to
    // itself it came and went with every opening, and React Native lost track of it: the rows
    // were blank, and the app crashed when they left ("Unable to find parentView"). Opening and
    // closing the dock three times was enough on an emulator, 2026-12-24.
    <View
      collapsable={false}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    >
      {onSelect ? (
        <Pressable
          onPress={onSelect}
          style={({ pressed }) => [styles.listRow, isNext && styles.listRowNext, pressed && styles.listRowPressed]}
          accessibilityRole="button"
          accessibilityLabel={description}
          accessibilityHint="Visar den här tiden på kartan."
        >
          {content}
        </Pressable>
      ) : (
        // Not every row can be scrubbed to: a night landmark, or a time that has no answer. A
        // plain View (rather than a disabled Pressable) is what stops a screen reader
        // announcing "knapp, inaktiverad" for a row that was never meant to be one.
        <View accessible accessibilityLabel={description} style={[styles.listRow, compact && styles.listRowCompact]}>
          {content}
        </View>
      )}
    </View>
  );
}

/**
 * The hairline where the schedule crosses midnight.
 *
 * At these latitudes a prayer routinely lands on a different calendar day than the card is
 * headed with, and the printed time gives no hint of it: at Kiruna on 14 June the sun does not
 * set at all, adhan's substitution puts Maghrib at 00:36 the following morning, and the row
 * read "Maghrib 00:36" directly under "ʿAṣr 17:41" — a number that looks like the small hours
 * already gone, twelve hours before it actually arrives. Default settings, 179 Maghrib-days
 * and 210 ʿIshāʾ-days a year across northern Sweden, and the same thing in reverse for a Fajr
 * that falls before midnight (Karesuando, 17 July: Fajr 23:58 above Shurūq 00:21).
 *
 * A rule and a caption rather than a per-row marker, and the caption says only what it can
 * defend. The three alternatives tried for the night group are all worse here for the same
 * reasons they were worse there (see NightGroup): a bare "+1" presumes the reader knows what
 * is incremented, a per-row weekday is noise on five rows to serve one, and naming the date
 * puts a second weekday on a card that already carries one. "Efter midnatt" is true of every
 * row below it in both directions — the ones that crossed forward, and the Fajr the rest of
 * the list crossed away from — and contradicts nothing above it.
 *
 * Deliberately invisible to a screen reader: it is a visual grouping of rows that each carry
 * the same fact in their own label, and announcing it as a heading would insert "efter
 * midnatt" twice into one row's reading.
 */
function DayBreak({ styles }: { styles: DockStyles }) {
  return (
    <View
      style={styles.dayBreak}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={styles.dayBreakCaption}>Efter midnatt</Text>
    </View>
  );
}

/**
 * The night's midpoint and last third, below the six prayers and visibly apart from them.
 *
 * Three deliberate departures from the rows above, each of which a later refactor would
 * plausibly "tidy" back into a bug:
 *
 *  1. **Not pressable.** A prayer row takes the map to the moment that prayer's line reaches
 *     the reader. Neither of these has a line, and both routinely fall after midnight, so a
 *     tap would turn the card to the next day and show nothing for it.
 *  2. **Muted ink.** These are voluntary. Painting them at the same strength as the five
 *     obligations is the one thing this group must never do.
 *  3. **Nothing marks the midnight crossing — and these rows do NOT get the DayBreak rule the
 *     six prayers above them now use.** That is an asymmetry, so it is worth stating plainly
 *     rather than leaving to be discovered: these times routinely land after midnight under a
 *     card headed with the evening's date, and three ways of saying so were tried and removed
 *     (a bare "+1", which presumes the reader knows what is incremented; a per-row weekday;
 *     and a "Natten mot måndag" heading, which puts two weekdays on one card and reads as a
 *     contradiction). What settles it is the group heading: "Natten" has already told the
 *     reader these belong to the night, so 01:31 needs no further gloss — whereas a Maghrib
 *     of 00:36 sits in a list of daytime obligations with nothing framing it, which is exactly
 *     the ambiguity DayBreak exists to remove. The rule marks a crossing the reader cannot
 *     otherwise see; here the caption above the group has already marked it.
 *
 *     If that ever stops feeling right, the fix is to feed NIGHT_ORDER through the same
 *     `daySides` computation rather than to bolt a second mechanism on beside it.
 */
export function NightGroup({
  styles,
  night,
  visible,
}: {
  styles: DockStyles;
  night: NightTimes;
  visible: boolean;
}) {
  return (
    <>
      {/* Announced as a heading, so a screen reader hears where the obligations stop. */}
      <View
        style={styles.nightRule}
        pointerEvents="none"
        accessibilityElementsHidden={!visible}
        importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      >
        <Text style={styles.nightCaption} accessibilityRole="header">
          Natten
        </Text>
      </View>
      {NIGHT_ORDER.map((key) => {
        const at = night[key];
        const time = formatTime(at);
        return (
          <ScheduleRow
            key={key}
            styles={styles}
            label={NIGHT_LABELS[key]}
            time={at === null ? '–' : time}
            muted
            compact
            visible={visible}
            accessibilityLabel={
              at === null
                ? `${NIGHT_SWEDISH_NAMES[key]}, kan inte beräknas`
                : `${NIGHT_SWEDISH_NAMES[key]} ${time}`
            }
          />
        );
      })}
    </>
  );
}
