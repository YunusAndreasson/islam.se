// The single bottom surface — it replaces both the old top StatusCard and the
// bottom TimeScrubber. One glass dock, pinned to the bottom, that grows upward.
//
// Gestalt proximity / common region: everything about *time* now lives together —
// the day scrubber, what prayer is next, and (when expanded) the full schedule.
// Progressive disclosure (Norman): collapsed it shows what's next + where you are
// + the scrubber, keeping the map the hero; a grab handle signifies it opens, and
// a drag/tap reveals the full list and the day stepper. The scrubber stays put
// at the bottom in both states so the control you reach for never moves.
//
// Feel: the scrubber runs on the UI thread (gesture-handler + a shared value), so
// the thumb tracks the finger at 60fps while the heavier map recompute is throttled
// on JS. Crossing a prayer ticks a selection haptic; tapping a row in the schedule
// eases the thumb to that moment (a deliberate travel, not a teleport) so the
// time-travel reads as something you did.
//
// Theme: the dock is CHROME, so its light/dark axis follows the phone's OS setting via
// useColors() — Apple Maps-style. The earlier sun-driven dock flip was retired and stays
// retired: the THEME never follows the sun, because that axis is app-wide (the Stack ground,
// every sheet) and would override a reader who locked Utseende: Ljust.
//
// Its GROUND does follow the sun, which is a different thing. `surface` was picked as a warm
// white card on warm parchment land — true at noon, and the wash repaints that land blue for
// half the day, which left a warm slab floating on a night sky. The tint now comes from
// theme/skyChrome, one value shared with every other card on the map. Ink, accent and brass
// are untouched: only the material under them changes temperature.
import type { PrayerTimes } from 'adhan';
import { useRouter } from 'expo-router';
import { type Ref, startTransition, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  GestureDetector,
  useCompetingGestures,
  useExclusiveGestures,
  useNativeGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  FadeIn,
  FadeOut,
  interpolate,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { FirstRunButton } from '@/components/intro/FirstRunButton';
import { useNavMetrics } from '@/components/nav/metrics';
import { GlassSurface, RESTING_TINT, SKY_TINT } from '@/components/ui/GlassSurface';
import { Icon } from '@/components/ui/Icon';
import { StepperPill } from '@/components/ui/StepperPill';
import { WeatherMark } from '@/components/weather/parts';
import { dayLine } from '@/lib/day-line';
import { alarmKit, useAlarmStatus } from '@/lib/fajr-alarm';
import { hapticSelection, hapticToggle } from '@/lib/haptics';
import { formatGregorian, formatHijri, formatShortDate } from '@/lib/hijri';
import { computeNightTimes, type NightTimes } from '@/lib/night-times';
import type { PrayerSelection } from '@/lib/prayer-preview';
import { prayerCountdown, prayerDayLabel } from '@/lib/prayer-summary';
import { formatTime, type LatLng, type NextPrayer, PRAYER_LABELS, PRAYER_ORDER, type PrayerKey } from '@/lib/prayer-times';
import { relativeDayLabel } from '@/lib/relative-day';
import type { PrayerSettings } from '@/lib/settings/types';
import { DOCK_TINT_OPACITY } from '@/lib/solar/palette';
import { edgesForPlace } from '@/lib/solar/twilight';
import { MAX_DAY_OFFSET, type SolarClock } from '@/lib/solar/useSolarClock';
import { useDayStepper } from '@/lib/useDayStepper';
import type { Forecast } from '@/lib/weather/forecast';
import { zonePrayerDate } from '@/lib/zone-time';
import { motion, radius, space } from '@/theme/tokens';
import { touchTarget } from '@/theme/touch';
import { useActiveScheme, useColors } from '@/theme/useColors';
import { useCardInsets } from '@/theme/window-layout';
import { useWidgetPlaced } from '@/widget/useWidgetPlaced';
import { DayPicker } from './DayPicker';
import { type DayMark, SolarTimeline } from './SolarTimeline';
import { NightGroup, PrayerRows, type ScheduleEntry } from './DockSchedule';
import { useTogglePan } from './dock-gesture';
import { dockMetrics } from './dock-metrics';
import { makeDockStyles } from './dock-styles';
import { usePageSwipe } from './usePageSwipe';

const DAY_MS = 86_400_000;

// Moving the dock changes where Yoga rounds its edges to physical pixels. The
// same content can then measure one pixel shorter and make the dock move again.
// Keep the larger reading within that pixel, but follow real content changes.
function measuredHeight(previous: number | null, height: number, scale: number): number {
  if (previous !== null && previous > height) {
    const lostPixels = Math.round(previous * scale) - Math.round(height * scale);
    if (lostPixels <= 1) return previous;
  }
  return height;
}

// The app's one canonical snap spring (tokens.motion.spring), aliased locally so the
// worklet call sites stay terse.
const SPRING = motion.spring;

/** Below this open-fraction the card counts as sitting on its collapsed seat. */
const MOUNT_EPSILON = 0.004;

// Dock heights (excluding the bottom safe-area inset, which the screen adds). The
// map reads these so it can frame Sweden *above* the dock in both states.
// The dock is a floating card: its bottom edge sits this far above the system
// gesture bar so it reads as a calm, separate surface — not welded to the screen
// edge (which feels stressful). The float + safe-area inset are added by the
// card's position, not its height.
export const DOCK_FLOAT = 6;

// Expanded = collapsed + the schedule block that unfolds above the hero (the date crown
// and the rows), because the content is bottom-pinned: opening the card adds exactly that
// block on top of the summary and scrubber, which never move.
//
// That block is MEASURED rather than declared. It was a constant (396 for the card, +108
// while the night group was on), and a constant cannot know the reader's text size: at
// Android's 1.5× the rows grew, the whole block slid up past the card's top edge, and the
// Hijri date — the line the crown exists for — was clipped away entirely while "Tisdag 25
// augusti" collided with the grab handle. Measuring also retires the night-group constant
// and covers a longer month name in any future locale.
//
// The fallback is only for the frame before the first onLayout: the six rows and the two
// date lines at the default text size, night group included when it is on (rule 12 + 4,
// caption 18 + 4, two compact rows of 30 — see listRowCompact).
const SCHEDULE_FALLBACK = 64 + 6 * touchTarget + space.sm;
const NIGHT_GROUP_FALLBACK = 98;
/** Stable identity so the `night` memo doesn't hand a fresh object down every render
 *  while the group is off. */
const EMPTY_NIGHT: NightTimes = { middleOfNight: null, lastThird: null };

export interface PrayerDockHandle {
  /** Returns true when this tap dismissed an open dock. */
  collapse: () => boolean;
  dismissCalendar: () => void;
  isScrubbing: () => boolean;
}

interface Props {
  forecast?: Forecast;
  dockTravel?: SharedValue<number>;
  /** Other entry points open the dock's own calendar instead of a second picker. */
  calendarRequested?: boolean;
  onCalendarClose?: () => void;
  ref?: Ref<PrayerDockHandle>;
  clock: SolarClock;
  onPrayer: (selection: PrayerSelection) => void;
  onStepPrayer: (direction: 1 | -1) => void;
  /** The user's own prayer times for the viewed day, straight from adhan. Typed as the
   *  library's own object rather than a `Record<PrayerKey, Date>` projection because the
   *  night group derives from the whole day (SunnahTimes needs the coordinates and
   *  parameters that ride along on it), and every caller already has one. */
  times: PrayerTimes;
  marks: DayMark[];
  next: NextPrayer | null;
  summary?: NextPrayer | null;
  /** Where `times` are for, which the line about the day is worked out for too. */
  coords: LatLng;
  locationLabel: string;
  previewingPlace?: boolean;
  onReturnToLive?: () => void;
  cityTransitionKey?: string;
  reduceCityMotion?: boolean;
  locationIsCached?: boolean;
  locationIsFallback?: boolean;
  /** A town chosen by hand, while the phone's clock shows another time than Sweden's. */
  awayFromTown?: boolean;
  settings: PrayerSettings;
  onWidget?: (openedAt: number) => void;
  /** The dock has been opened or closed. The map does not refit: the dock opens over it. */
  onExpandedChange?: (expanded: boolean) => void;
}

export function PrayerDock({
  forecast,
  ref,
  dockTravel,
  calendarRequested = false,
  onCalendarClose,
  clock,
  onPrayer,
  onStepPrayer,
  times,
  marks,
  next,
  summary = next,
  coords,
  locationLabel,
  previewingPlace = false,
  onReturnToLive,
  cityTransitionKey,
  reduceCityMotion = false,
  locationIsFallback = false,
  locationIsCached = false,
  awayFromTown = false,
  settings,
  onWidget,
  onExpandedChange,
}: Props) {
  const router = useRouter();
  const widgetPlaced = useWidgetPlaced();
  const insets = useSafeAreaInsets();
  // Ink, accent and brass: the OS theme's, never the sun's (see the header).
  const c = useColors();
  const scheme = useActiveScheme();
  const cityEntering = !reduceCityMotion && cityTransitionKey ? FadeIn.duration(motion.base) : undefined;
  const cityExiting = reduceCityMotion ? undefined : FadeOut.duration(motion.base);
  // The card's own ground follows the sky it floats on (see theme/skyChrome); everything
  // else about the dock — ink, accent, brass — stays on the palette.
  const cardInsets = useCardInsets(space.md);
  const { fontScale, scale, width: screenWidth, height: screenHeight } = useWindowDimensions();
  // The stepper beside the date takes 100 dp, so a slightly larger text cut »25 december« short.
  const roomyDate = screenWidth < 360 || fontScale > 1.3 || (screenWidth < 400 && fontScale > 1.15);
  const stackedSummary = fontScale > 1.3;
  const nextWeather = summary && forecast?.at(summary.at);
  const wrapWeather = screenWidth / fontScale < 295;
  const metrics = dockMetrics(fontScale);
  const { laneTop } = useNavMetrics();
  const styles = useMemo(() => makeDockStyles(c, fontScale), [c, fontScale]);

  // Card heights are the card itself; the float + safe-area inset live in the
  // position (bottom), so the card sits clear above the gesture bar.
  const COLLAPSED = metrics.collapsed;
  const mapRoom = screenHeight - insets.top - insets.bottom - DOCK_FLOAT - laneTop - COLLAPSED;
  // The night group is opt-in, so the open card grows only for the readers who asked for
  // it. Everyone else sees the dock they had.
  const showNight = settings.showNightTimes;

  const [expanded, setExpanded] = useState(false);
  // Whether the schedule subtree is in the tree AT ALL — deliberately not `expanded`. The
  // rows reveal off `height` on the UI thread (see ScheduleRow), which can only track a
  // half-open drag if they already exist while the finger is moving. Keyed to `expanded`
  // they did not: the card grew an EMPTY box under the thumb and the whole list popped in at
  // release, so the dock never finished opening until you let go of it. Driven by the
  // reaction further down, off the card's own height.
  const [mounted, setMounted] = useState(false);
  // The gate the schedule actually renders behind. `expanded` alone is too LATE — it only
  // flips at release, which is the whole bug this pair exists to fix — and `mounted` alone is
  // too narrow, since it comes off a reaction that only speaks while the height is moving.
  // Either one opens the window: the reaction opens it early, under the finger, and holds it
  // through the closing spring; `expanded` guarantees it for every path that never animates
  // at all (assistive-tech activation of the handle, and the test renderer).
  const showSchedule = expanded || mounted;

  const [measuredSchedule, setMeasuredSchedule] = useState<number | null>(null);
  const [measuredHeader, setMeasuredHeader] = useState(64);
  const scheduleHeight = measuredSchedule === null ? null : Math.ceil(measuredSchedule);
  const headerHeight = Math.ceil(measuredHeader);
  // All the room there is below the map's top row. A third of the map used to be kept clear,
  // and on a 360 dp phone that hid ʿIshāʾ, or half of it, behind a scroll nothing hinted at:
  // the open card is there to show the whole day.
  const scheduleRoom = Math.max(96, mapRoom - 12);
  const onHeaderLayout = (e: LayoutChangeEvent) => {
    const { height } = e.nativeEvent.layout;
    setMeasuredHeader((previous) => measuredHeight(previous, height, scale));
  };
  const onScheduleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      // ONLY a layout with the rows actually in it describes the open card. Before the first
      // open the rows are absent, and accepting that empty layout would set
      // EXPANDED to a height with no schedule inside it: the card opened to a sliver, sat
      // there under the thumb, and jumped to its real height only once release mounted the
      // rows. That two-stage open is most of why the dock read as waiting for the finger to
      // come off it. Gated on the same `showSchedule` the rows render behind, so the callback
      // that receives a layout is always the one that was current for the render producing it.
      if (!showSchedule) return;
      const { height } = e.nativeEvent.layout;
      setMeasuredSchedule((previous) => measuredHeight(previous, height, scale));
    },
    [showSchedule, scale],
  );
  const EXPANDED =
    COLLAPSED + Math.min(scheduleRoom, scheduleHeight === null ? SCHEDULE_FALLBACK + (showNight ? NIGHT_GROUP_FALLBACK : 0) : headerHeight + scheduleHeight);

  /**
   * EXPANDED as the GESTURES see it, and the reason it is a shared value rather than the plain
   * constant they used to close over.
   *
   * gesture-handler will not swap a handler's config once it has begun, so a touch that is
   * already in flight keeps the worklet it started with — including whatever EXPANDED was at
   * that moment. That used to be harmless, because the schedule only mounted once the card was
   * already moving and the measurement therefore landed after the gesture was over. Arming the
   * mount at touch-down (see armSchedule) moves the first measurement INTO the gesture: the
   * rows mount, the block lays out, EXPANDED jumps from the fallback to what it really is, and
   * the finger lifts into a worklet still holding the old number. Measured on the emulator, the
   * first open then settled ~50 dp short and stayed there — the date crown clipped under the
   * grab handle — while every open after it was correct.
   *
   * Reading the target at spring time fixes that at the root, and covers the same staleness for
   * the night group being toggled while a finger is down.
   */
  const expandedSV = useSharedValue(EXPANDED);

  const height = useSharedValue(COLLAPSED);
  const startHeight = useSharedValue(COLLAPSED);
  // Peak finger travel within one toggle gesture — see TOGGLE_DRAG_SLOP.
  const farthest = useSharedValue(0);
  // The calendar sheet. Local to the dock: it writes through clock.goToDay and holds no
  // state of its own beyond which month is being browsed.
  const [pickingDay, setPickingDay] = useState(false);

  // One open-fraction (0 collapsed → 1 expanded) that EVERY reveal reads, so the
  // whole dock unfolds off a single continuous value instead of three independent
  // recomputations swapping on a JS boolean. The spring can overshoot past EXPANDED,
  // so every interpolate() below clamps. (Reanimated's canonical bottom-sheet pattern.)
  const progress = useDerivedValue(() => (height.get() - COLLAPSED) / (EXPANDED - COLLAPSED));

  // The mounted flag follows the card's own height rather than any gesture callback, because
  // the height is the one thing a drag, a tap, a fling and the launch reveal all agree on —
  // and because a gesture that arms a flag has no matching event to disarm it (a tap cancels
  // the pan that would have; a spring outlives the release that started it). The mirrors are
  // a shared value so the worklet never reads React state.
  const mountedSV = useSharedValue(false);
  // Where the card is HEADED — which is not what its height says for the frame right after a
  // release, because a spring that has just been handed a target has not moved yet.
  // A cancelled drag can safely return to this target even mid-animation.
  const targetOpen = useSharedValue(false);

  // Mounting the schedule is the most expensive render the dock does, and keying it to the
  // card's height meant paying it WHILE the finger was already dragging — on the very frames
  // the gesture is judged by. `onBegin` fires when the pan starts receiving touches, before it
  // has activated, so the rows go into the tree during the ~10 dp of travel gesture-handler
  // needs before it will even call onUpdate. Nothing appears any earlier: the reveal is still
  // driven entirely by `height`, and at rest every row interpolates to opacity 0.
  const armSchedule = () => {
    'worklet';
    if (mountedSV.get()) return;
    mountedSV.set(true);
    scheduleOnRN(setMounted, true);
  };
  // ...and give the rows back when that touch turns out not to have moved the card. The
  // reaction below is the normal unmount path, but it only speaks when the height CHANGES, so
  // a touch that never became a drag and never toggled anything — a tap on the hero's own "Nu"
  // chip, a system-cancelled touch — would otherwise strand a full schedule behind a closed
  // card, which is precisely the tree a screen reader must not find (see ScheduleRow).
  const disarmScheduleIfIdle = () => {
    'worklet';
    if (!mountedSV.get() || targetOpen.get() || progress.get() > MOUNT_EPSILON) return;
    mountedSV.set(false);
    scheduleOnRN(setMounted, false);
  };

  useAnimatedReaction(
    () => height.get() - COLLAPSED,
    (travel) => {
      if (dockTravel) dockTravel.set(Math.max(0, travel));
      // In the tree as soon as the card is off its seat (~1px of the travel), out again once
      // it has settled back onto it — so rows are never torn out from under a moving edge.
      const wantMounted = travel > MOUNT_EPSILON * (expandedSV.get() - COLLAPSED);
      if (wantMounted !== mountedSV.get()) {
        mountedSV.set(wantMounted);
        scheduleOnRN(setMounted, wantMounted);
      }

    },
  );

  // State change on the JS thread (from gesture worklets via scheduleOnRN): flip the flag,
  // tap a light haptic on a real open/close, and notify the host if it cares.
  /** Records the dock's new state, with no feedback of its own. */
  const settleExpanded = useCallback(
    (open: boolean) => {
      // The spring is already running on the UI thread. Treat the settled flags as
      // non-urgent so React can yield instead of making that animation wait behind them.
      startTransition(() => {
        setExpanded(open);
      });
      onExpandedChange?.(open);
    },
    [onExpandedChange],
  );
  /** The dock snapping open or shut under the reader's own finger: the toggle tick, then
   *  the same bookkeeping. */
  const applyExpanded = useCallback(
    (open: boolean) => {
      if (open !== expanded) hapticToggle(open);
      settleExpanded(open);
    },
    [expanded, settleExpanded],
  );

  const toggleFromAccessibility = () => {
    const open = !targetOpen.get();
    targetOpen.set(open);
    height.set(withSpring(open ? EXPANDED : COLLAPSED, SPRING));
    applyExpanded(open);
  };

  const togglePan = {
    height,
    startHeight,
    farthest,
    expanded: expandedSV,
    targetOpen,
    collapsed: COLLAPSED,
    armSchedule,
    disarmScheduleIfIdle,
    applyExpanded,
  };

  // No velocity handoff here: a tap and an assistive-tech activation start the card from rest,
  // which is what the bare token means.
  const tap = useTapGesture({
    maxDeltaX: 14,
    onDeactivate: (e) => {
      if (e.canceled) return;
      const ceiling = expandedSV.get();
      const open = height.get() < (COLLAPSED + ceiling) / 2;
      targetOpen.set(open);
      // Re-arm rather than trust the pan's. useExclusiveGestures lets this tap win only once
      // the pan has FAILED, so the pan's onFinalize — and with it the disarm — has already run
      // by the time we get here, on a card still sitting at its collapsed height. Without this
      // the tap-to-open path would unmount the schedule and mount it again one frame later,
      // spending the render onBegin exists to move out of the way.
      armSchedule();
      height.set(withSpring(open ? ceiling : COLLAPSED, SPRING));
      scheduleOnRN(applyExpanded, open);
    },
  });

  // A date picked from a shortcut opens the dock with the same spring as a drag. The calendar
  // selection already has its own haptic.
  function open() {
    targetOpen.set(true);
    height.set(withSpring(EXPANDED, SPRING));
    settleExpanded(true);
  }

  // `height` is a shared value seeded once, so a schedule that measures a different height —
  // the night group being switched on under an open card, the reader's text size, or simply
  // the very first measurement replacing SCHEDULE_FALLBACK — would leave the card at the old
  // height and clip (or strand blank space under) the new rows. Re-aim it.
  //
  // On the UI thread, off `targetOpen`, because that is the only account of where the card is
  // headed that is already true when a gesture has just aimed it. A card that is closed or on
  // its way closed wants no re-aim at all — which is also what keeps the first open quiet: the
  // rows mount at touch-down now, so the measurement lands while the finger is still on the
  // card, and `targetOpen` is still false until the release decides.
  useAnimatedReaction(
    () => expandedSV.get(),
    (next, prev) => {
      if (prev === null || next === prev) return;
      if (!targetOpen.get()) return;
      height.set(withSpring(next, SPRING));
    },
  );
  // Publish the new target, and nothing else. Re-aiming the card belongs to the reaction above:
  // on the first open the measurement lands in the same breath as the gesture, before React has
  // committed `expanded`, so an effect gated on that state left the card ~50 dp short with the
  // date crown clipped under the grab handle. Measured on an emulator, every time.
  useEffect(() => { expandedSV.set(EXPANDED); }, [EXPANDED, expandedSV]);

  useEffect(() => {
    if (!targetOpen.get()) height.set(COLLAPSED);
  }, [COLLAPSED, height, targetOpen]);

  // Handle: drag OR tap toggles. Hero: drag-only — a Pan needs movement to activate,
  // so a tap on the hero's "Nu" chip (preview mode) still reaches its Pressable
  // instead of being stolen by a toggle-tap.
  //
  // Making the hero itself tappable was tried and reverted (2026-08-19). Wrapping its
  // layers in a Pressable inside this GestureDetector does not give the nested chip and
  // "Välj ort" button the touch the way plain nested Pressables would: on Android a tap
  // on the chip fired BOTH — the clock returned to live AND the dock toggled — while taps
  // on the hero's own empty spacer registered inconsistently. Doing it properly needs a
  // native gesture on each nested button plus a hero tap that blocks them, which is a lot
  // of arbitration to hang on the dock's two most delicate controls. The handle above
  // remains the toggle.
  const scrollRoom = Math.max(0, scheduleRoom - headerHeight);
  const canScroll = expanded && scheduleHeight !== null && scheduleHeight > scrollRoom;
  const scrollY = useSharedValue(0);
  useEffect(() => {
    // Removing the rows can reset native scroll position without a scroll event.
    if (!canScroll) scrollY.set(0);
  }, [canScroll, scrollY]);
  const onScroll = useAnimatedScrollHandler(e => {
    scrollY.set(Math.max(0, e.contentOffset.y));
  });
  const nativeScroll = useNativeGesture({ shouldCancelWhenOutside: false });
  const listPan = useTogglePan(togglePan, false, scrollY);
  const listGesture = useSimultaneousGestures(nativeScroll, listPan);
  const headerPan = useTogglePan(togglePan, false);
  const horizontal = usePageSwipe(onStepPrayer, true);
  const handlePan = useTogglePan(togglePan, true);
  const gesture = useExclusiveGestures(handlePan, tap);
  const vertical = useTogglePan(togglePan, false);
  const heroGesture = useCompetingGestures(horizontal.gesture, vertical);

  const dragging = useSharedValue(false);
  useImperativeHandle(ref, () => ({
    isScrubbing: () => dragging.get(),
    dismissCalendar: () => setPickingDay(false),
    collapse() {
      if (!targetOpen.get() && !expanded) return false;
      targetOpen.set(false);
      height.set(withSpring(COLLAPSED, SPRING));
      // Silent: a tap on the map that puts the dock away is a dismissal, and the policy in
      // lib/haptics gives dismissals no haptic — the card sliding down is the feedback.
      settleExpanded(false);
      return true;
    },
  }));

  const heightStyle = useAnimatedStyle(() => ({ height: height.get() }));
  // Follow the same drag/spring as the schedule: lighter glass when collapsed,
  // stronger backing as the prayer rows appear. Only the tint changes opacity;
  // the native glass and its ancestors keep alpha 1, as required by iOS.
  const glassTintStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      progress.get(), [0, 1], [RESTING_TINT, DOCK_TINT_OPACITY.expanded], Extrapolation.CLAMP,
    ),
  }));
  // One reversible reveal for the whole schedule. The summary never fades or swaps.
  const scheduleReveal = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.35], [0, 1], Extrapolation.CLAMP),
  }));

  // The way back to now confirms with a tick.
  const resetClock = onReturnToLive ?? clock.reset;
  const resetToNow = useCallback(() => {
    hapticSelection();
    resetClock();
  }, [resetClock]);

  // Where the slider's sky changes colour, as the map's does at this place.
  const edges = useMemo(() => edgesForPlace(coords.latitude, clock.dayStart, clock.dayLength, 'day', settings),
    [coords.latitude, clock.dayStart, clock.dayLength, settings]);

  // The night that BEGINS on the viewed day. Derived from the same `times` object the
  // rows above render, so the two can never disagree; computeNightTimes returns null where
  // the values would be meaningless (see lib/night-times.ts). Skipped entirely when the
  // group is off, so a reader who never asked pays nothing for it.
  const night = useMemo(
    () => (showNight ? computeNightTimes(times) : EMPTY_NIGHT),
    [showNight, times],
  );
  // Which calendar day each row's time actually falls on, relative to the day the card is
  // headed with: −1 the evening before, 0 this day, +1 after midnight — and, per row, whether
  // the list crosses a boundary just above it. See DayBreak for why the distinction has to be
  // drawn at all.
  //
  // Plain arithmetic off the clock's own two numbers rather than a startOfZoneDay per row:
  // every slot sits within ±14 h of its own solar noon, so there is at most one boundary each
  // side, and this stays free of Intl. Memoised on the day rather than computed in the render
  // body because the dock re-renders every 30 s for the countdown while the schedule beneath
  // it changes only when the viewed day does.
  const { goToDay } = clock;
  const stepDay = useDayStepper(clock);
  const daySides = useMemo(() => {
    const dayEnd = clock.dayStart + clock.dayLength;
    let lastSide: number | null = null;
    // Keyed by prayer rather than by position: the rows are rendered from PRAYER_ORDER, and a
    // Record makes that lookup total where an array index would be `| undefined`.
    const out = {} as Record<PrayerKey, ScheduleEntry>;
    for (const key of PRAYER_ORDER) {
      const date = times[key];
      const at = date instanceof Date ? date.getTime() : Number.NaN;
      const valid = Number.isFinite(at);
      const side = valid ? (at < clock.dayStart ? -1 : at >= dayEnd ? 1 : 0) : null;
      // Only a real time can move the boundary: a "–" belongs to no day.
      const crosses = side !== null && lastSide !== null && side !== lastSide;
      if (side !== null) lastSide = side;
      out[key] = { at, valid, time: valid ? formatTime(date) : '–', side, crosses };
    }
    return out;
  }, [times, clock.dayStart, clock.dayLength]);

  // `next` and `onPrayer` are new on every tick of the clock. What the rows are given is not
  // (see PrayerRows).
  const nextKey = next && !next.nextDay && !next.previousDay ? next.key : undefined;
  const latestOnPrayer = useRef(onPrayer);
  useEffect(() => { latestOnPrayer.current = onPrayer; });
  const selectPrayer = useCallback((selection: PrayerSelection) => latestOnPrayer.current(selection), []);

  const cd = summary ? prayerCountdown(summary.at - clock.now) : null;

  // The day being viewed (midday avoids any DST edge), labelled in both calendars.
  // The Hijri line is the point — it honours the user's `hijriOffset` so it can be
  // aligned to the local mosque's sighting. Memoised on the day + offset so the two
  // Intl/Hijri formats don't re-run on every 30 s tick or scrub frame (the dock
  // re-renders for the countdown, but the viewed DAY rarely changes).
  //
  // Both lines label the STOCKHOLM calendar day. formatGregorian pins its own time
  // zone, so the midday instant is enough; formatHijri reads local date FIELDS, so it
  // gets zonePrayerDate (a local Date carrying the Stockholm Y/M/D) — passing the
  // instant would read the DEVICE's calendar day and let the two lines disagree by a
  // day on a phone far from Europe/Stockholm.
  // Which day is on screen, relative to the real today. Everything below that says
  // "i dag" reads this rather than assuming the viewed day is today.
  const onToday = clock.dayOffset === 0;
  const alarm = useAlarmStatus();
  const offerAlarm = alarmKit && !previewingPlace && onToday && clock.mode === 'live';
  const morning = offerAlarm && times.fajr.getTime() > clock.now;
  const tomorrow = offerAlarm && next?.key === 'fajr' && next.nextDay && !morning;
  const target = tomorrow ? next.at : times.fajr.getTime();
  const wake = alarm.confirmed.find(row => row.fajr === target && row.at > clock.now);
  const alarmButton = (morning || tomorrow) && expanded ? (
    <Pressable accessibilityRole="button"
      accessibilityLabel={wake ? 'Ändra Fajr-larm kl. ' + formatTime(new Date(wake.at)) : 'Ställ in Fajr-larm för nästa Fajr'}
      onPress={() => router.navigate('/fajr-larm')}
      testID="dock-fajr-alarm"
      style={({ pressed }) => [styles.alarmAction, pressed && styles.pressed]}>
      <Icon name={wake ? 'alarmSet' : 'alarm'} size={20} color={wake ? c.accent : c.inkMuted} />
      <Text style={styles.listLabel}>{wake ? 'Fajr-larm' : 'Ställ in Fajr-larm'}{tomorrow ? ' i morgon' : ''}</Text>
      <Text style={styles.alarmTime}>{formatTime(new Date(wake?.at ?? target))}</Text>
    </Pressable>
  ) : null;

  const { hijriLabel, gregorianLabel, shortDate } = useMemo(
    () => {
      const midday = new Date(clock.dayStart + DAY_MS / 2);
      // The year appears only when the viewed day is in a different one. On today and its
      // neighbours it is noise; twelve months out, "26 maj" alone is actively misleading.
      const sameYear =
        midday.getFullYear() === new Date(clock.todayStart + DAY_MS / 2).getFullYear();
      return {
        hijriLabel: formatHijri(zonePrayerDate(clock.dayStart), settings.hijriOffset),
        gregorianLabel: formatGregorian(midday, { year: !sameYear }),
        shortDate: formatShortDate(midday) + (sameYear ? '' : ` ${midday.getFullYear()}`),
      };
    },
    [clock.dayStart, clock.todayStart, settings.hijriOffset],
  );

  // What is out of the ordinary about the day on view. »I kväll« and »i morgon« are only true
  // of the present, so a day or an hour that is being browsed gets its name and nothing more.
  const note = dayLine({
    coords,
    dayStart: clock.dayStart,
    hijriOffset: settings.hijriOffset,
    live: onToday && clock.mode === 'live' ? { now: clock.now, dhuhr: times.dhuhr.getTime() } : null,
  });

  const nextAt = summary?.at;
  const occurrenceDay = useMemo(() => nextAt == null ? null : prayerDayLabel(nextAt, clock.todayStart),
    [nextAt, clock.todayStart]);
  const emptyDayLabel = 'Inga fler böner';

  // The "time left" / return-to-now control, shared by both hero layouts: live →
  // the countdown; scrubbed → a chip that taps back to now (the only such control,
  // so it's never duplicated or shown dead).
  // Shared with the timeline's spoken value: one formatting pass per clock update.
  const viewedTime = clock.fraction === 1 ? '24:00' : formatTime(new Date(clock.now));
  const previewingTime = clock.mode === 'scrub';
  // The return-to-now control needs the full row at large text sizes.
  const weatherByCountdown = stackedSummary && !previewingTime;
  const handleLabel = previewingTime
    ? onToday ? 'Förhandsvisning' : `Visar ${shortDate}`
    : undefined;
  const viewedWhen = onToday ? viewedTime : `${relativeDayLabel(clock.dayOffset)} ${viewedTime}`;
  // A listener stepping between landmarks should hear what they landed on,
  // including sunrise, which is deliberately absent from the next-prayer heading.
  const landmark = clock.mode === 'scrub'
    ? PRAYER_ORDER.find(key => Math.abs(daySides[key].at - clock.now) <= 1)
    : undefined;
  const spokenTime = landmark ? `${landmark === 'sunrise' ? 'Soluppgång' : PRAYER_LABELS[landmark]}, ${viewedWhen}` : viewedWhen;
  const aside =
    clock.mode === 'live' ? (
      cd ? (
        <Text style={styles.countdown} numberOfLines={1} accessibilityLabel={cd.text}>
          {cd.kind === 'now' ? cd.text : cd.kind === 'soon' ? (
            <>{'< 1'}<Text style={styles.countdownUnit}> min</Text></>
          ) : (
            <>
              <Text style={styles.countdownPrefix}>om </Text>
              {cd.h > 0 ? <>{cd.h}<Text style={styles.countdownUnit}> tim</Text></> : null}
              {cd.m > 0 ? <>{cd.h > 0 ? ' ' : ''}{cd.m}<Text style={styles.countdownUnit}> min</Text></> : null}
            </>
          )}
        </Text>
      ) : null
    ) : (
      <Pressable
        onPress={resetToNow}
        style={({ pressed }) => [styles.previewControls, pressed && styles.pressed]}
        accessibilityRole="button"
        // The badge is 23 dp tall. The line under it is free to tap, and so are the card's edge
        // and the gap to the time; above it is the handle, which is a later sibling and wins.
        hitSlop={{ bottom: 18, left: 12, right: 16 }}
        accessibilityLabel={previewingPlace ? 'Här och nu. Tillbaka till din plats.'
          : onToday ? 'Återgå till nu' : 'Återgå till i dag'}
        accessibilityValue={{ text: viewedWhen }}
      >
        <Text style={styles.previewTime} testID="prayer-preview-time" numberOfLines={1}>
          {viewedTime}
        </Text>
        <View style={styles.previewBadge}>
          <Icon name={onToday || previewingPlace ? 'restore' : 'today'} size={13} color={c.onAccentSoft} />
          <Text style={styles.previewBadgeText}>{previewingPlace ? 'Här och nu' : onToday ? 'Nu' : 'I dag'}</Text>
        </View>
      </Pressable>
    );

  // Name the city the times are calculated for, including when it is the default.
  // Keep the manual picker available without going through GPS permission.
  // A town chosen by hand is a Swedish one. On a phone whose clock shows another time, the
  // times are right for the town and read wrongly here, and only the reader knows which.
  const placeLink = locationIsFallback
    ? { text: 'Stockholm (standard) · Välj ort', spoken: 'Välj ort. Tiderna gäller Stockholm.' }
    : awayFromTown
      ? { text: `${locationLabel} · Är du på resa?`,
          spoken: `Är du på resa? Tiderna gäller ${locationLabel}, men telefonens klocka går efter en annan tidszon. Byt ort.` }
      : null;
  const place = placeLink ? (
    <Pressable
      // Navigation to byt-plats — no haptic (lib/haptics policy), same as PlaceHeader's link.
      // `from` only tells byt-plats which surface sent the reader, for its Location Set.
      onPress={() => router.navigate({ pathname: '/(settings)/byt-plats', params: { from: 'dock' } })}
      // The row is only caption-height, so widen the target without touching layout —
      // the hero shares a stable height between its two states. Kept at 10: reaching further
      // up sends this button's slop into `heroTop`, where the "Nu" chip sits, and heroSub
      // is the later sibling — so wherever the two line up horizontally on a narrow screen
      // a tap meant for the chip would land here and navigate away instead. The chip is
      // the only way out of scrub mode; it does not lose ties to a place picker.
      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
      style={({ pressed }) => [styles.placePick, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={placeLink.spoken}
    >
      <Icon name="place" size={13} color={c.accent} />
      <Text style={styles.placePickText} numberOfLines={1}>
        {placeLink.text}
      </Text>
    </Pressable>
  ) : (
    <Text style={[styles.subPlace, locationIsCached && styles.cachedPlace]} numberOfLines={1}>
      {/* The town first: on a narrow phone it is the end of the line that is cut. */}
      {locationIsCached ? `${locationLabel} · senast känd plats` : locationLabel}
    </Text>
  );

  return (
    <Animated.View
      testID="prayer-dock"
      style={[styles.shadowWrap, cardInsets, { bottom: insets.bottom + DOCK_FLOAT }, heightStyle]}
      pointerEvents="box-none"
    >
      <View style={styles.clip}>
        {/* Pass borderRadius onto GlassSurface so the native Liquid Glass layer (iOS) clips
            its own corners — UIVisualEffectView does NOT honour ancestor `overflow: hidden`
            reliably, which is why the dock's corners were jagged on iOS. The tint locks the
            surface colour to the chrome's translucent card-glass so it doesn't drift with
            what the OS sampled under the glass (the same wash drift that made cog ≠ compass
            at dawn before). */}
        <GlassSurface
          style={StyleSheet.absoluteFill}
          borderRadius={radius.xl}
          interactive
          tint={SKY_TINT}
          tintStyle={glassTintStyle}
        />

        {/* The card floats above the gesture bar (see DOCK_FLOAT), so the content only
            needs its own internal breathing here — no system-inset clearance. */}
        <View style={[styles.content, { paddingBottom: space.sm }]} pointerEvents="box-none">
          {/* Keep the scroll view at its final size throughout the spring. Only
              the clipping viewport changes, so releasing a partial drag never
              flips the alignment or reflows the rows under the finger. */}
          <View
            testID="dock-schedule-viewport"
            style={[styles.scheduleViewport, { bottom: COLLAPSED - metrics.handle }]}
          >
            <Animated.View
              style={[{ maxHeight: scheduleRoom, flexShrink: 0 }, scheduleReveal]}
              pointerEvents={expanded ? 'auto' : 'none'}
              accessibilityElementsHidden={!expanded}
              importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
            >
              {/* Date left, stepper right — NOT a chevron either side of the date. Flanking it
                  pushed both date lines in by a 48 dp button, so the crown sat on a different
                  leading edge from every row beneath it and the forward glyph floated 13 dp in
                  from the times' right edge: a card that looked misaligned at both margins.
                  Now the date, the rows, the hero and the sub-line all start on the same
                  edge, and the stepper's pill ends where the time column does. */}
              <GestureDetector gesture={headerPan}>
                <View style={styles.dateHeader} testID="dock-calendar-header" onLayout={onHeaderLayout}>
                <View style={[styles.dateRow, roomyDate && styles.dateRowRoomy]}>
                  <Pressable
                    // Opens the day picker sheet — navigation, so no haptic (lib/haptics policy).
                    onPress={() => setPickingDay(true)}
                    testID="prayer-dock-date"
                    accessibilityRole="button"
                    // ⚠️ BOTH DATES, in the order they are printed. This label once named only
                    // the Gregorian one, so a screen reader user heard "Lördag 22 augusti" and
                    // never once heard "8 Rabīʿ al-awwal 1448". The Hijri date is the second
                    // line now, but it is still on the card, so it is still in the label.
                    accessibilityLabel={`${gregorianLabel}, ${hijriLabel}`}
                    accessibilityHint="Öppnar kalendern."
                    style={({ pressed }) => [styles.dateTap, roomyDate && styles.dateTapRoomy, pressed && styles.pressed]}
                  >
                    {/* Swedish date on top. The stepper beside it and the calendar it opens
                        both move through CIVIL days, so the date they change is the headline;
                        the Hijri date is the quiet line under it.

                        The disclosure chevron rides the title it opens, the way a picker title
                        does on both platforms. It replaced a calendar glyph at the far end of
                        the row, which put three accent glyphs side by side once the stepper
                        moved over there. */}
                    <View style={styles.dateTitle}>
                      <Text style={styles.dateGreg} numberOfLines={roomyDate ? undefined : 1}>
                        {gregorianLabel}
                      </Text>
                      <Icon
                        name="chevronDown"
                        size={20}
                        color={c.accent}
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                      />
                    </View>
                    <Text style={styles.dateHijri} numberOfLines={roomyDate ? undefined : 2}>
                      {hijriLabel}
                    </Text>
                  </Pressable>
                  <StepperPill
                    onStep={stepDay}
                    canStepBack={clock.dayOffset > -MAX_DAY_OFFSET}
                    canStepForward={clock.dayOffset < MAX_DAY_OFFSET}
                    backLabel="Föregående dag"
                    forwardLabel="Nästa dag"
                  />
                </View>
                {note && <Text style={styles.dayNote}>{note}</Text>}
                </View>
              </GestureDetector>
              <GestureDetector gesture={listGesture}>
                <Animated.ScrollView
                  testID="dock-schedule-scroll"
                  style={{ maxHeight: scrollRoom, flexGrow: 0, flexShrink: 1, marginHorizontal: -space.sm }}
                  contentContainerStyle={{ paddingHorizontal: space.sm }}
                  scrollEnabled={canScroll}
                  // Android: the rows fade out at an edge that hides more of them.
                  fadingEdgeLength={canScroll ? touchTarget : 0}
                  bounces={false}
                  overScrollMode="never"
                  onScroll={onScroll}
                  scrollEventThrottle={16}
                >
                  <Animated.View key={cityTransitionKey ?? 'home'} entering={cityEntering} exiting={cityExiting}
                    style={styles.list} testID="dock-schedule" onLayout={onScheduleLayout}>
                    {showSchedule && (
                      <PrayerRows styles={styles} entries={daySides} nextKey={landmark === 'sunrise' ? landmark : nextKey} forecast={forecast}
                        wrapWeather={wrapWeather} scheme={scheme} visible={expanded} onSelect={selectPrayer} />
                    )}
                    {/* The night's two voluntary landmarks, when asked for. Set apart by a rule
                        and a caption rather than merged into the list above: a reader glancing
                        at this card must be able to see where the obligations stop. */}
                    {showSchedule && showNight ? <NightGroup styles={styles} night={night} visible={expanded} /> : null}
                    {alarmButton}
                    {expanded && onWidget && !widgetPlaced && <FirstRunButton label="Lägg till widget" trailingIcon="chevronRight" onPress={() => onWidget(Date.now())} />}
                  </Animated.View>
                </Animated.ScrollView>
              </GestureDetector>
              <View style={styles.scheduleDivider} pointerEvents="none" />
            </Animated.View>
          </View>

          <View testID="dock-footer" style={styles.footer}>
            {/* One persistent summary anchors both states and remains a drag affordance. */}
            <GestureDetector gesture={heroGesture}>
              <View style={styles.hero} testID="dock-summary">
                <Animated.View key={cityTransitionKey ?? 'home'} entering={cityEntering} exiting={cityExiting}
                  style={[styles.heroLayer, horizontal.style]} pointerEvents="auto">
                  <View style={[styles.heroTop, stackedSummary && styles.heroTopStacked]}>
                    {summary ? (
                      <View style={styles.summaryName} testID="dock-prayer-heading">
                        <Text style={styles.heroPrayer} numberOfLines={1}
                          accessibilityActions={[{ name: 'previousPrayer', label: 'Föregående bön' },
                            { name: 'nextPrayer', label: 'Nästa bön' }]}
                          onAccessibilityAction={({ nativeEvent }) => {
                            if (nativeEvent.actionName === 'previousPrayer') onStepPrayer(-1);
                            if (nativeEvent.actionName === 'nextPrayer') onStepPrayer(1);
                          }}>
                          {summary.key === 'sunrise' ? 'Fajr slutar' : PRAYER_LABELS[summary.key]}
                        </Text>
                        {occurrenceDay && (
                          <Text style={styles.prayerDay} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                            {occurrenceDay}
                          </Text>
                        )}
                      </View>
                    ) : (
                      <Text style={styles.heroNone} numberOfLines={1}>
                        {emptyDayLabel}
                      </Text>
                    )}
                    {!stackedSummary && <View style={styles.flex} />}
                    {/* Unconditional, NOT `next ? aside : null`. When there is no next
                        prayer the collapsed dock previously had NO way back to now — and
                        day navigation makes that routine rather than exotic: one step onto
                        a Kiruna polar-winter day is enough. */}
                    {weatherByCountdown && nextWeather ? (
                      <View style={styles.stackedAside}>
                        {aside}
                        <WeatherMark weather={nextWeather} compact />
                      </View>
                    ) : aside}
                  </View>

                  {summary ? (
                    <View style={styles.heroSub}>
                      <Text style={styles.subTime}>{formatTime(new Date(summary.at))}</Text>
                      {nextWeather && !weatherByCountdown && <WeatherMark weather={nextWeather} compact />}
                      <Text style={styles.subSep}>·</Text>
                      {place}
                    </View>
                  ) : place}
                </Animated.View>

              </View>
            </GestureDetector>

            <SolarTimeline
              dragging={dragging}
              styles={styles}
              fraction={clock.fraction}
              marks={marks}
              coords={coords}
              edges={edges}
              dayStart={clock.dayStart}
              dayLength={clock.dayLength}
              onScrub={clock.setFraction}
              spokenTime={spokenTime}
              scheme={scheme}
              showNow={onToday && clock.mode === 'scrub'}
            />
          </View>
        </View>

        <View style={styles.handleRow}>
          <GestureDetector gesture={gesture}>
            <Animated.View
              style={styles.handleHit}
              accessible
              testID="prayer-dock-toggle"
              accessibilityRole="button"
              accessibilityLabel={expanded ? 'Dölj bönetider' : 'Visa alla bönetider'}
              accessibilityState={{ expanded }}
              // Always an object: going back to `undefined` leaves Android with no
              // content description at all, so TalkBack loses the handle's name.
              accessibilityValue={{ text: handleLabel ?? '' }}
              onAccessibilityTap={toggleFromAccessibility}
              accessibilityActions={Platform.OS === 'android' ? [{ name: 'activate' }] : undefined}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'activate') toggleFromAccessibility();
              }}
            >
              <View style={styles.grip} testID="prayer-dock-grip" />
              {handleLabel && <Text numberOfLines={1} style={styles.previewLabel}>{handleLabel}</Text>}
            </Animated.View>
          </GestureDetector>
        </View>
      </View>

      {/* Outside `clip`, so the sheet is not cropped by the card's rounded overflow, and
          after it, so it layers above. It is inside shadowWrap, which is the dock's own
          absolutely-positioned box — hence zero effect on the dock's height. */}
      {/* Always rendered: closing has to leave the Modal up for the sheet's fade-out (see
          DayPicker). Closed, it renders nothing. */}
      <DayPicker
        open={pickingDay || calendarRequested}
        dayStart={clock.dayStart}
        todayStart={clock.todayStart}
        hijriOffset={settings.hijriOffset}
        onPick={(instant) => {
          // goToDay always starts a preview, even for the day already in view.
          // Returning to today should restart the clock and keep the chosen city.
          if (instant === clock.todayStart) {
            if (clock.mode !== 'live') clock.reset();
          } else if (instant !== clock.dayStart) {
            goToDay(instant);
          }
          if (calendarRequested && !targetOpen.get()) open();
          setPickingDay(false);
          onCalendarClose?.();
        }}
        onClose={() => {
          setPickingDay(false);
          onCalendarClose?.();
        }}
      />
    </Animated.View>
  );
}
