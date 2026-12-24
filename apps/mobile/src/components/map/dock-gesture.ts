// The drag that opens and closes the dock: how far a finger must go to mean it, what a release
// means, and the pan that the handle, the summary, the date header and the list each get one of.
import { usePanGesture } from 'react-native-gesture-handler';
import { type SharedValue, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { motion } from '@/theme/tokens';

const SPRING = motion.spring;

// How far a finger must travel before a toggle gesture counts as a DRAG rather than a press
// that wobbled. gesture-handler hands the pan priority over the tap the moment a touch clears
// its own activation slop (~10 dp), and the pan then decided the outcome by height — which for
// a barely-moved card reads "below MID, so closed", so it sprang the card back to exactly where
// it already sat, changed no state and fired no haptic. A dead press, and the reason a
// slightly-imprecise tap on the handle did nothing at all.
//
// The value is picked from what is at stake either side of it, not from feel. Guess too high
// and a small deliberate drag toggles instead of snapping back — trivially undone. Guess too
// low and the press is dead — indistinguishable, to the user, from a broken control. So it sits
// well clear of the platform's own tap threshold (8 dp on Android, ~10 pt on iOS) while staying
// an eighth of the ~200 dp the card actually travels: past this the finger has expressed a
// direction, below it the card has moved a distance nobody can see.
const TOGGLE_DRAG_SLOP = 24;
/** Vertical travel (pt) that activates the dock's drag, and horizontal travel that fails
 *  it first — wider, so a diagonal drag that is mostly vertical still wins. */
const TOGGLE_ACTIVE_OFFSET: [number, number] = [-10, 10];
const TOGGLE_FAIL_OFFSET: [number, number] = [-14, 14];
/** Past this, a release is a fling and its DIRECTION decides — below it, the card's position does. */
const FLING_VELOCITY = 350;
const DISMISS_PULL = 80;

/** Only the part of a downward swipe left after scrolling back to the first row. */
export function schedulePull(translation: number, startOffset: number, offset: number) {
  'worklet';
  return offset > 0 ? 0 : Math.max(0, translation - startOffset);
}

/**
 * How much of a pull PAST the open height the card actually travels.
 *
 * A hard stop at the limit reads as a broken control: the finger keeps moving and the card
 * refuses, which is the one thing no native sheet does. Only the TOP end stretches. The card
 * is bottom-pinned and clipped, so growing past EXPANDED simply opens a band of glass above
 * the date crown — exactly what an iOS sheet does when you pull it past its largest detent —
 * while shrinking below COLLAPSED would crop the scrubber off the bottom of its own card.
 * The floor stays hard.
 */
const OVERDRAG_RESISTANCE = 0.12;

/**
 * Where a finished toggle gesture leaves the card: `true` to open, `false` to close.
 *
 * Pure, and exported so the rule can be exercised directly — each branch below is a distinct
 * way the dock has misread a gesture, and none of them is visible from reading the caller.
 */
export function resolveToggle(g: {
  /**
   * Peak |finger travel| during the gesture, in points.
   *
   * NOT the card's travel: the card is clamped at both ends, so pushing DOWN on an
   * already-closed dock moves it zero points, and a card-travel reading would call that a tap
   * and open the very thing being pushed shut. NOT the final translation either: a drag that
   * goes up and comes back to the origin ends at zero, and the user who changed their mind
   * would have had it open on them.
   */
  travelled: number;
  /** The card's height when the finger landed. */
  startHeight: number;
  /** Its height at release. */
  height: number;
  velocityY: number;
  mid: number;
}): boolean {
  'worklet';
  // A press that merely drifted is still a press — resolve it the way `tap` does, from where
  // the gesture began rather than from a height that never meaningfully changed.
  if (g.travelled <= TOGGLE_DRAG_SLOP) return g.startHeight < g.mid;
  if (g.velocityY < -FLING_VELOCITY) return true;
  if (g.velocityY > FLING_VELOCITY) return false;
  return g.height > g.mid;
}

/** What the dock's toggle drag reads and drives. */
export interface TogglePanState {
  height: SharedValue<number>;
  startHeight: SharedValue<number>;
  farthest: SharedValue<number>;
  /** The open height, on the UI thread. */
  expanded: SharedValue<number>;
  targetOpen: SharedValue<boolean>;
  collapsed: number;
  /** Worklets — each carries its own 'worklet' directive. */
  armSchedule: () => void;
  disarmScheduleIfIdle: () => void;
  /** JS-thread state change, reached through scheduleOnRN. */
  applyExpanded: (open: boolean) => void;
}

/**
 * A drag that grows/shrinks the dock and snaps open/closed on release. A hook, so the handle
 * and the hero each get their OWN gesture — gesture-handler does not allow one gesture on two
 * GestureDetectors. The callbacks are written inline in the config on purpose: that is what
 * the worklets Babel plugin recognises and workletizes for `usePanGesture`, and a config
 * assembled elsewhere and passed in would reach the UI thread as plain JS functions.
 */
export function useTogglePan({
  height,
  startHeight,
  farthest,
  expanded,
  targetOpen,
  collapsed,
  armSchedule,
  disarmScheduleIfIdle,
  applyExpanded,
}: TogglePanState, isHandle: boolean, scrollY?: SharedValue<number>) {
  const initialScroll = useSharedValue(0);
  return usePanGesture({
    // Vertical only. With no offsets a sideways swipe across the hero activated this pan,
    // travelled almost nothing vertically, and resolveToggle read it as a tap — so brushing
    // the dock on the way to the map opened it. Now a horizontal move fails the gesture
    // before it can activate. Presses are unaffected: the handle has its own tap, and the
    // hero is a drag affordance, not a button.
    maxPointers: 1,
    activeOffsetY: TOGGLE_ACTIVE_OFFSET,
    failOffsetX: TOGGLE_FAIL_OFFSET,
    onBegin: () => {
      if (scrollY) initialScroll.set(scrollY.get());
      armSchedule();
    },
    onActivate: () => {
      startHeight.set(height.get());
      farthest.set(0);
    },
    onUpdate: (e) => {
      const ceiling = expanded.get();
      // The list consumes the distance back to its first row. Continuing the
      // same pull moves the sheet, without a second swipe or a bounce.
      let travel = e.translationY;
      if (scrollY) {
        travel = schedulePull(travel, initialScroll.get(), scrollY.get());
        if (!travel && !farthest.get()) return;
      }
      const raw = startHeight.get() - travel;
      // Soft ceiling, hard floor — see OVERDRAG_RESISTANCE.
      height.set(
        raw > ceiling
          ? ceiling + (raw - ceiling) * OVERDRAG_RESISTANCE
          : Math.max(collapsed, raw),
      );
      // The FARTHEST the finger ever got, not where it ended: a gesture that goes up and
      // comes back to the origin was a drag the user changed their mind about, and reading
      // only the final translation would call it a tap and toggle the card open.
      farthest.set(Math.max(farthest.get(), Math.abs(travel)));
    },
    // Runs for a cancelled drag too (`e.canceled`), deliberately: a card the system took the
    // touch away from still has to come to rest open or shut, not stop wherever it was.
    onDeactivate: (e) => {
      const ceiling = expanded.get();
      if (scrollY && !farthest.get()) return;
      // Only a press on the handle may toggle on a wobble. Give a cancelled
      // drag or a glancing swipe over the summary back to its original target.
      if (e.canceled || (!isHandle && farthest.get() <= TOGGLE_DRAG_SLOP)) {
        height.set(withSpring(targetOpen.get() ? ceiling : collapsed, SPRING));
        return;
      }
      const mid = (collapsed + ceiling) / 2;
      const open = resolveToggle({
        travelled: farthest.get(),
        startHeight: startHeight.get(),
        height: height.get(),
        velocityY: e.velocityY,
        // Long schedules can fill the screen. A deliberate downward pull
        // should not require dragging half a screen to dismiss them.
        mid: targetOpen.get() && farthest.get() > TOGGLE_DRAG_SLOP ? Math.max(mid, ceiling - DISMISS_PULL) : mid,
      });
      targetOpen.set(open);
      // Hand the finger's own momentum to the spring. gesture-handler reports velocityY in
      // POINTS PER SECOND and `height` is in points, so the only conversion needed is the
      // sign: the card grows as the finger goes up, which is negative translationY. Without
      // this the card stopped dead at the lift and the spring restarted from rest — a visible
      // stall at the exact moment the finger leaves, and the one thing that read as "not a
      // real sheet" however well the rest of the reveal tracked the drag.
      //
      // overshootClamping comes WITH it, not instead of it. Released from rest this spring
      // (ζ ≈ 0.91) overshoots by about a third of a point and nobody could see it; carrying a
      // hard flick's momentum, it has the energy to bounce a visible band of empty glass in
      // above the date crown, or to crop the scrubber at the other end. The card is clipped
      // to its own height, so there is nothing on either side for it to bounce into.
      height.set(withSpring(open ? ceiling : collapsed, {
        ...SPRING,
        velocity: -e.velocityY,
        overshootClamping: true,
      }));
      scheduleOnRN(applyExpanded, open);
    },
    onFinalize: disarmScheduleIfIdle,
  });
}
