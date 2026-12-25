// The dock steps by day. Here the reader can swipe by month or open the
// heading to jump across years. Only a date or “I dag” changes the clock.
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hapticSelection } from '@/lib/haptics';
import { formatHijri, HIJRI_MONTHS, SWEDISH_MONTHS, toHijri } from '@/lib/hijri';
import { relativeDayLabel } from '@/lib/relative-day';
import { MAX_DAY_OFFSET } from '@/lib/solar/useSolarClock';
import { useAnnouncement } from '@/lib/useAnnouncement';
import { addZoneDays, getDisplayZone, zonePrayerDate, zoneParts } from '@/lib/zone-time';
import { motion, type Palette, radius, space, type } from '@/theme/tokens';
import { useSkyGlass } from '@/theme/skyChrome';
import { useColors } from '@/theme/useColors';
import { GlassSurface } from '@/components/ui/GlassSurface';
import { CloseButton } from '@/components/ui/CloseButton';
import { Icon } from '@/components/ui/Icon';
import { StepperPill } from '@/components/ui/StepperPill';
import { almanacTilt, MoonDisc } from '@/components/moon/MoonDisc';
import { useMoonInk } from '@/components/moon/moonInk';
import { usePageSwipe } from './usePageSwipe';
import { moonPhaseAt } from '@/lib/moon/ephemeris';

// Monday first, as in Swedish calendars.
const WEEKDAYS = ['måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag'];
// One of seven calendar columns. Not `100 / 7`%: seven of those add up to a hair over 100 in
// Yoga's float32, and Android then wraps the Sunday cell to the next row.
const DAY_COLUMN = '14.28%';
const MOON_PX = 20;
const DAY_BUBBLE = 32;
interface Props {
  /** Display-zone midnight of the day currently on screen. */
  dayStart: number;
  /** Display-zone midnight of the real today — drives the "i dag" ring and the rails. */
  todayStart: number;
  /** The reader's Hijri adjustment (settings.hijriOffset), so the month line under the
   *  title agrees with the Hijri date the dock prints. */
  hijriOffset?: number;
  /** Pick a day at display-zone midnight. */
  onPick: (instant: number) => void;
  onClose: () => void;
}

/** Which calendar month (in the display zone) a day belongs to, and where the grid starts.
 *  Built from zoneParts rather than a local Date so a phone in another timezone
 *  cannot render a month offset by one day — the same pin the rest of the app uses. */
export interface MonthGrid {
  title: string;
  /** Display-zone midnight of the 1st. */
  first: number;
  /** Display-zone midnight of the last day. */
  last: number;
  /** Leading nulls pad the row so the 1st lands under its weekday column; trailing nulls
   *  fill the grid out to {@link GRID_CELLS}, so every month is the same six rows tall. */
  cells: (number | null)[];
}

/** Six weeks of seven days — the tallest a month can need (a 31-day month starting on a
 *  Sunday pads six leading blanks), and therefore the height EVERY month is drawn at.
 *
 *  A ragged grid moves the controls. The sheet is anchored to the dock's bottom edge and
 *  grows upward, so a five-row month sits 40 dp lower than a six-row one — and paging from
 *  one to the other slides the ‹ › ✕ row up from under the reader's finger mid-tap. The
 *  next tap then lands on the grid below the header, which PICKS a day and closes the
 *  sheet: page through the year quickly and you arrive at a date you never chose. Padding
 *  costs an empty row on short months, which is what every platform date picker does. */
export const GRID_CELLS = 42;

export function monthGrid(anchor: number): MonthGrid {
  const { y, mo, d } = zoneParts(anchor);
  // Step back to the 1st, then forward one day at a time. addZoneDays throughout
  // rather than +24 h arithmetic: a month can contain a DST transition, and a naive step
  // stalls on the 25-hour day (see zone-time).
  const first = addZoneDays(anchor, 1 - d);

  // JS getUTCDay is Sunday-0; Swedish calendars are Monday-first, so rotate.
  const firstWeekday = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7;

  const cells: (number | null)[] = Array.from({ length: firstWeekday }, () => null);
  let cursor = first;
  let last = first;
  while (zoneParts(cursor).mo === mo) {
    cells.push(cursor);
    last = cursor;
    cursor = addZoneDays(cursor, 1);
  }
  while (cells.length < GRID_CELLS) cells.push(null);
  return { title: `${SWEDISH_MONTHS[mo - 1]} ${y}`, first, last, cells };
}

/** The 1st of the next month, or the last day of the previous one — i.e. a day that is
 *  certainly IN the adjacent month.
 *
 *  Not "anchor ± 28 days", which was the first thing written here and is wrong: from the
 *  1st of a 31-day month, +28 lands on the 29th of the SAME month and the pager does
 *  nothing. Stepping off the end of the current month is the only definition that holds
 *  for every month length, February and leap years included. */
export function adjacentMonth(anchor: number, delta: 1 | -1): number {
  const { y, mo, d } = zoneParts(anchor);
  if (delta === -1) return addZoneDays(anchor, -d);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return addZoneDays(anchor, daysInMonth - d + 1);
}

/**
 * The Hijri month(s) a Gregorian month overlaps — "Rabīʿ al-awwal – Rabīʿ al-ākhir 1448".
 *
 * A Gregorian month always straddles two Hijri months (a lunar month is ~29.5 days) and at
 * most three; naming the first and last is the honest short form. The year is written once
 * when both ends share it and on each end when the span crosses Muḥarram. Each day goes
 * through zonePrayerDate, the same civil-noon Date the dock's own Hijri line is built from,
 * so the two can never disagree about which day is which.
 */
export function hijriSpan(grid: MonthGrid, offsetDays = 0): string {
  const a = toHijri(zonePrayerDate(grid.first), offsetDays);
  const b = toHijri(zonePrayerDate(grid.last), offsetDays);
  const name = (m: number) => HIJRI_MONTHS[m - 1];
  if (a.year === b.year && a.month === b.month) return `${name(a.month)} ${a.year}`;
  if (a.year === b.year) return `${name(a.month)} – ${name(b.month)} ${a.year}`;
  return `${name(a.month)} ${a.year} – ${name(b.month)} ${b.year}`;
}

/** "september 2026" → "September 2026": the grid title is a heading, so it opens with a
 *  capital, the way the dock's "Fredag 18 september" does. Spoken labels keep the bare
 *  lower-case month, because there it sits mid-sentence ("3 september 2026, i morgon"). */
const heading = (title: string): string => title.charAt(0).toUpperCase() + title.slice(1);

/**
 * The month sheet over the map. Mounted while `open`, and for one fade after it closes: the
 * Modal has to outlive its content, or the sheet's exit animation has nothing to play in.
 * The dock used to unmount the whole picker on close, so the sheet and its backdrop vanished
 * in one frame while the fade-out written for them never ran. Closed, this renders nothing
 * and builds no month.
 */
export function DayPicker({ open = true, onClose, ...rest }: Props & { open?: boolean }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(c), [c]);
  const reduceMotion = useReducedMotion();
  const [present, setPresent] = useState(open);
  const [year, setYear] = useState<number | null>(null);
  if (!open && year !== null) setYear(null);
  const back = () => year === null ? onClose() : setYear(null);
  // Opening is adopted in render (no frame of nothing), and so is closing when there is no
  // fade to wait for; otherwise closing waits out the fade below.
  if (open && !present) setPresent(true);
  if (!open && present && reduceMotion) setPresent(false);
  useEffect(() => {
    if (open || !present) return;
    const timer = setTimeout(() => setPresent(false), motion.fast);
    return () => clearTimeout(timer);
  }, [open, present, reduceMotion]);
  if (!present) return null;
  return (
    // Back during the fade-out must not close it a second time.
    // Without the navigation bar the window was sometimes laid out short of the screen's bottom:
    // the dimming stopped above the gesture bar, and the calendar stood that much higher.
    <Modal transparent visible onRequestClose={open ? back : undefined} statusBarTranslucent
      navigationBarTranslucent={Platform.OS === 'android'} animationType="none">
      <GestureHandlerRootView
        style={[
          styles.modalRoot,
          { paddingBottom: insets.bottom + space.sm, paddingTop: insets.top + space.sm },
        ]}
      >
        {/* A browsed month holds midnights in the previous zone after travelling. */}
        {open && <DayPickerSheet key={getDisplayZone()} {...rest} onClose={onClose} year={year} setYear={setYear} onBack={back} />}
      </GestureHandlerRootView>
    </Modal>
  );
}

interface SheetProps extends Props {
  year: number | null;
  setYear: Dispatch<SetStateAction<number | null>>;
  onBack: () => void;
}

function DayPickerSheet({ dayStart, todayStart, hijriOffset = 0, onPick, onClose, year, setYear, onBack }: SheetProps) {
  const c = useColors();
  // The sheet opens out of the dock and sits in its slot over the map, so its ground is the
  // dock's — the sky-tinted surface every card on the map shares (theme/skyChrome) — not
  // the palette's noon card. Off the map (the Moon sheet's own picker, tests) there is no
  // provider and this is exactly `c.surface`.
  const sky = useSkyGlass();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const bubbleHeight = Math.max(DAY_BUBBLE, Math.ceil(type.lead.fontSize * fontScale * 1.25 + 4));
  const cellHeight = bubbleHeight + MOON_PX + 2 + space.xs + space.sm;
  // Four rows of months replace the weekday strip and six rows of dates.
  const monthHeight = (6 * cellHeight + type.caption.lineHeight * fontScale + 2 * space.sm + StyleSheet.hairlineWidth) / 4;
  // Reserve room for “September 2026”, the disclosure arrow and a 48dp close
  // target. Move Today down as a unit before the longest month would wrap.
  const contentWidth = Math.min(width - 2 * space.md, 520) - 2 * space.md;
  const compact = contentWidth < 100 + 210 * fontScale;
  const shortMonths = contentWidth / 3 < 90 * fontScale + 2 * space.sm;
  const ink = useMoonInk();
  const styles = useMemo(() => makeStyles(c), [c]);
  const reduceMotion = useReducedMotion();
  // The month being BROWSED, which drifts away from the selected day as the user pages.
  // Seeded from the viewed day so the sheet opens showing where they already are.
  const [anchor, setAnchor] = useState(dayStart);
  const pendingAnchor = useRef(dayStart);
  const grid = useMemo(() => monthGrid(anchor), [anchor]);
  const viewed = zoneParts(grid.first);
  const today = zoneParts(todayStart);
  const cells = useMemo(() => grid.cells.map(day => day === null ? null : {
    hijri: formatHijri(zonePrayerDate(day), hijriOffset),
    day,
    label: zoneParts(day).d,
    phase: moonPhaseAt(new Date(day + 12 * 60 * 60 * 1000)),
  }), [grid, hijriOffset]);

  const minDay = addZoneDays(todayStart, -MAX_DAY_OFFSET);
  const maxDay = addZoneDays(todayStart, MAX_DAY_OFFSET);

  // Paging stops exactly where the range does: the adjacent month is reachable when the
  // day immediately outside this one still falls inside the rails.
  const canPageBack = grid.first > minDay;
  const canPageForward = grid.last < maxDay;
  // Pages off the PENDING anchor, not the rendered `grid`. Both look equivalent and are
  // not: re-rendering the sheet (42 cells) over the open dock takes long enough that taps
  // arriving during it are delivered together the moment JS frees, React batches them into
  // one render, and every call in the batch would read the same committed `grid` and ask
  // for the same neighbouring month. Twelve taps on "Nästa månad" paged TWO months
  // (measured on an emulator, 2026-08-25) — and paging a year ahead to find Ramadan is
  // exactly what this control is for. Check the pending anchor before ticking.
  const monthStep = (delta: 1 | -1): void => {
    const next = adjacentMonth(pendingAnchor.current, delta);
    if (next < minDay || next > maxDay) return;
    pendingAnchor.current = next;
    hapticSelection();
    setAnchor(next);
  };

  const min = zoneParts(minDay);
  const max = zoneParts(maxDay);
  const step = (delta: 1 | -1) => {
    if (year === null) return monthStep(delta);
    if (year + delta < min.y || year + delta > max.y) return;
    hapticSelection();
    setYear(y => y === null ? null : Math.max(min.y, Math.min(max.y, y + delta)));
  };
  const page = usePageSwipe(step);

  function showMonth(y: number, month: number) {
    // Count civil dates in UTC, then walk that many local days. Using a UTC
    // instant directly would open the previous month west of Greenwich.
    const days = (Date.UTC(y, month - 1, 1) - Date.UTC(viewed.y, viewed.mo - 1, 1)) / 86_400_000;
    const next = addZoneDays(grid.first, days);
    pendingAnchor.current = next;
    setAnchor(next);
    setYear(null);
  }

  const title = year === null ? heading(grid.title) : String(year);
  // The month named in the header is what paging changes. Opening the sheet already reads it,
  // and a day picked on the way out is not a page turned: hence the day it was OPENED on.
  const [opened] = useState(dayStart);
  useAnnouncement(anchor === opened && year === null ? null : title);
  function pick(day: number) {
    if (day !== dayStart) hapticSelection();
    onPick(day);
  }

  const todayButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="I dag"
      accessibilityHint="Visar dagens bönetider och återgår till aktuell tid."
      onPress={() => pick(todayStart)}
      style={({ pressed }) => [styles.todayButton, pressed && styles.pressed]}
    >
      <Text style={styles.todayLabel}>I dag</Text>
    </Pressable>
  );
  const caption = (
    <Text
      testID="calendar-hijri-caption"
      style={[styles.hijri, compact && styles.hijriStacked, { minHeight: 2 * type.footnote.lineHeight * fontScale }]}
      textBreakStrategy="balanced"
      lineBreakStrategyIOS="push-out"
    >
      {year === null ? hijriSpan(grid, hijriOffset) : 'Välj månad'}
    </Text>
  );

  return (
    <>
      {/* The dim fades with the sheet, both ways, instead of cutting in and out under it. */}
      <Animated.View
        style={styles.backdrop}
        entering={reduceMotion ? undefined : FadeIn.duration(motion.fast)}
        exiting={reduceMotion ? undefined : FadeOut.duration(motion.fast)}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessible={false}
          testID="calendar-backdrop"
        />
      </Animated.View>
      <Animated.View
        entering={reduceMotion ? undefined : FadeIn.duration(motion.fast)}
        exiting={reduceMotion ? undefined : FadeOut.duration(motion.fast)}
        style={[styles.wrap, { maxHeight: height - insets.top - insets.bottom - 2 * space.sm }]}
        accessibilityViewIsModal
        onAccessibilityEscape={onBack}
      >
        <GlassSurface style={styles.sheet} borderRadius={radius.xl} tint={sky.surface}>
          <View testID="calendar-header" style={styles.head}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={year === null ? `${title}, välj månad och år` : `${year}, visa dagar`}
              accessibilityState={{ expanded: year !== null }}
              onPress={() => setYear(year === null ? viewed.y : null)}
              style={({ pressed }) => [styles.titleBlock, pressed && styles.pressed]}
            >
              <Text
                testID="calendar-month-title"
                accessibilityLiveRegion="polite"
                style={styles.title}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {title}
              </Text>
              <Icon name="chevronDown" size={22} color={c.accent} style={year !== null && styles.up} />
            </Pressable>
            {!compact && todayButton}
            <CloseButton accessibilityLabel="Stäng kalendern" onPress={onClose} />
          </View>
          <ScrollView key={year === null ? 'days' : 'months'} contentContainerStyle={styles.sheetContent} bounces={false}>
            {compact && caption}
            <View style={styles.controls}>
              {compact ? todayButton : caption}
              <StepperPill
                onStep={step}
                canStepBack={year === null ? canPageBack : year > min.y}
                canStepForward={year === null ? canPageForward : year < max.y}
                backLabel={year === null ? 'Föregående månad' : 'Föregående år'}
                forwardLabel={year === null ? 'Nästa månad' : 'Nästa år'}
              />
            </View>

            {year === null && (
              <View style={styles.weekRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {WEEKDAYS.map((w) => (
                  <Text key={w} style={styles.weekday} numberOfLines={1} adjustsFontSizeToFit>
                    {w.slice(0, 2)}
                  </Text>
                ))}
              </View>
            )}

            <GestureDetector gesture={page.gesture}>
              <Animated.View testID={year === null ? 'calendar-grid' : 'calendar-months'} style={[styles.grid, page.style]}>
                {year !== null ? SWEDISH_MONTHS.map((name, i) => {
                  const month = i + 1;
                  const selected = year === viewed.y && month === viewed.mo;
                  const current = year === today.y && month === today.mo;
                  const disabled = (year === min.y && month < min.mo) || (year === max.y && month > max.mo);
                  return (
                    <Pressable
                      key={name}
                      accessibilityRole="button"
                      accessibilityLabel={`${heading(name)} ${year}`}
                      accessibilityState={{ selected, disabled }}
                      disabled={disabled}
                      onPress={() => showMonth(year, month)}
                      style={({ pressed }) => [
                        styles.monthCell,
                        { height: monthHeight },
                        disabled && styles.off,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View style={[styles.monthBubble, current && styles.monthToday, selected && styles.daySelected]}>
                        <Text
                          style={[styles.monthText, current && styles.dayMarked, selected && styles.daySelectedText]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {heading(shortMonths ? name.slice(0, 3) : name)}
                        </Text>
                      </View>
                    </Pressable>
                  );
                }) : cells.map((cell, i) => {
                  if (cell === null) {
                    // Blanks: before the 1st, and after the last out to the fixed six rows.
                    // Keyed by index because they carry no identity of their own; they are pure
                    // layout — an empty cell holds the grid's height, nothing more.
                    // biome-ignore lint/suspicious/noArrayIndexKey: padding cells have no id
                    return <View key={`pad-${i}`} style={[styles.cell, { height: cellHeight }]} />;
                  }
                  const { day, label, phase } = cell;
                  const selected = day === dayStart;
                  const isToday = day === todayStart;
                  const outOfRange = day < minDay || day > maxDay;
                  return (
                    <Pressable
                      key={day}
                      disabled={outOfRange}
                      onPress={() => pick(day)}
                      accessibilityRole="button"
                      // The spoken label carries the relative day too, so a screen-reader user
                      // hears "14 — om 12 dagar" rather than a bare number with no anchor.
                      accessibilityLabel={`${label} ${grid.title}, ${relativeDayLabel(
                        Math.round((day - todayStart) / 86_400_000),
                      )}`}
                      accessibilityValue={{ text: `${WEEKDAYS[i % 7]}, ${cell.hijri}` }}
                      accessibilityState={{ selected, disabled: outOfRange }}
                      // Distinct cells: expanding hit slop would select neighboring days.
                      style={({ pressed }) => [styles.cell, { height: cellHeight }, outOfRange && styles.off, pressed && styles.pressed]}
                    >
                      <View style={[styles.dayBubble, { width: bubbleHeight, height: bubbleHeight }, selected && styles.daySelected]}>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          style={[
                            styles.dayText,
                            isToday && styles.dayMarked,
                            selected && styles.daySelectedText,
                          ]}
                        >
                          {label}
                        </Text>
                        {isToday && !selected ? <View pointerEvents="none" style={styles.dayToday} /> : null}
                      </View>
                      {/* The moon is overlapping shapes, and Android fades each of them on its
                          own, which drew a seam down the middle of every one. */}
                      <View needsOffscreenAlphaCompositing style={styles.moon}>
                        <MoonDisc
                          staticIcon
                          size={MOON_PX}
                          illumination={phase.illumination}
                          tilt={almanacTilt(phase.phaseAngle < 180)}
                          {...ink}
                        />
                      </View>
                    </Pressable>
                  );
                })}
              </Animated.View>
            </GestureDetector>
          </ScrollView>
        </GlassSurface>
      </Animated.View>
    </>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    // Bottom safe-area spacing belongs to the modal, independent of the dock height.
    modalRoot: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: space.md },
    backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.32)' },
    wrap: { width: '100%', maxWidth: 520, alignSelf: 'center' },
    sheet: {
      flexShrink: 1,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.hairline,
    },
    sheetContent: { paddingHorizontal: space.sm, paddingBottom: space.sm },
    head: {
      flexDirection: 'row', alignItems: 'center', paddingTop: space.sm,
      paddingStart: space.lg, paddingEnd: space.sm, gap: space.xs,
    },
    titleBlock: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.xs },
    title: { ...type.headline, flexShrink: 1, color: c.ink, fontVariant: ['tabular-nums'] },
    up: { transform: [{ rotate: '180deg' }] },
    todayButton: { flexShrink: 1, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    todayLabel: { ...type.bodyStrong, color: c.accent },
    controls: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: space.sm, gap: space.sm, marginBottom: space.sm,
    },
    hijri: { ...type.footnote, color: c.inkMuted, flexShrink: 1 },
    hijriStacked: { marginHorizontal: space.sm },
    weekRow: {
      flexDirection: 'row', paddingBottom: space.sm, marginBottom: space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.hairline,
    },
    // Seven equal columns; each cell is 1/7 of the row so the grid aligns with the header
    // whatever the screen width.
    weekday: { ...type.caption, fontWeight: type.label.fontWeight, color: c.inkMuted, width: DAY_COLUMN, textAlign: 'center' },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    monthCell: { width: '33.333333%', justifyContent: 'center', paddingHorizontal: space.xs },
    monthBubble: {
      minHeight: 48, alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: space.xs, borderRadius: radius.round,
    },
    monthToday: { borderWidth: 1, borderColor: c.accent },
    monthText: { ...type.bodyStrong, color: c.ink },
    moon: { marginTop: space.xs, opacity: 0.76 },
    // Keep the moon close to its date, with more space between calendar rows.
    // Padding alone gives empty cells a 10dp height. Entire blank weeks must take
    // exactly as much room as populated ones, otherwise the pager slides down in February.
    cell: { width: DAY_COLUMN, alignItems: 'center', paddingTop: 2, paddingBottom: space.sm, paddingHorizontal: 2 },
    dayBubble: {
      maxWidth: '100%',
      borderRadius: radius.round,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayToday: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: radius.round, borderWidth: 1, borderColor: c.accent },
    daySelected: { backgroundColor: c.accent },
    daySelectedText: { color: c.onAccent, fontWeight: '700' },
    // Let dayBubble center the natural text height. A full-height Text stays top-aligned
    // on iOS, where Android's textAlignVertical has no effect.
    dayText: { fontSize: type.lead.fontSize, fontWeight: '500', width: '100%', includeFontPadding: false, textAlign: 'center', color: c.ink, fontVariant: ['tabular-nums'] },
    dayMarked: { color: c.accent, fontWeight: '700' },
    off: { opacity: 0.3 },
    pressed: { opacity: 0.6 },
  });
}
