import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ColorSchemeName, I18nManager, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, type SharedValue, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { hapticGrab, hapticRelease, hapticSelection } from '@/lib/haptics';
import { SCRUB_RADIUS, SCRUB_SLOP, scrubGrabOffset, scrubTrackX, touchesThumb } from '@/lib/map/scrub-grab';
import { ackScrub, beginScrub, EMPTY_SCRUB_MAILBOX, offerScrub, type ScrubMailbox } from '@/lib/map/scrub-pipeline';
import type { LatLng, PrayerKey } from '@/lib/prayer-times';
import { FUTURE_MARK_OPACITY, prayerColorFor, SKY_TRACK_OPACITY } from '@/lib/solar/palette';
import { skyTrack } from '@/lib/solar/sky-track';
import type { TwilightEdges } from '@/lib/solar/twilight';
import { LIVE_TICK_MS } from '@/lib/solar/useSolarClock';
import { makeTimelineWarp } from '@/lib/timeline-warp';
import { motion } from '@/theme/tokens';
import { type DockStyles, PRAYER_DOT, THUMB } from './dock-styles';

/** Hours the ruler under the scrubber marks; multiples of six also have labels. Positioned by their true fraction of the
 *  viewed day (see `ticks`) rather than spaced evenly, so the ruler agrees with the
 *  prayer marks and thumb — which have always been placed off the REAL 23/24/25 h day. */
const HOUR_TICKS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
// The timeline declares accessibilityRole="adjustable"; these are the actions that role
// promises. Module-level so the array identity is stable across renders.
const TIMELINE_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }] as const;
/** Fallback step for the adjustable timeline where there is no further prayer to land on. */
const TIMELINE_STEP_MS = 15 * 60_000;
/** How far the finger must travel ALONG THE TRACK before a drag ships another time to the
 *  clock. ≈0.6 px on a 375 pt screen — under the eye's threshold for the readout, and the
 *  brake on how often the whole solar field is rebuilt mid-drag. */
const SCRUB_SEND_STEP = 0.0025;
const SPRING = motion.spring;
/** How much the thumb swells while held. */
const THUMB_GRAB_SCALE = 1.16;

export interface DayMark {
  key: PrayerKey;
  /** 0..1 position within the day. */
  fraction: number;
}

// The 24-hour day slider, presented as a restrained prayer timeline: one absolute
// control — every instant has one place on the track and the thumb is always under the
// finger — on a track painted with the day's own sky (lib/solar/sky-track). The axis is not uniform: the minutes
// around each prayer are given more of the track than the empty hours, because at 5.8
// min/px a finger's wobble was a twenty-minute jump exactly where the reader was aiming.
// lib/timeline-warp.ts holds that map and the reasoning; here, the rule is simply that
// EVERYTHING positioned on the track goes through `warp.toTrack` — fill, marks, thumb and
// the hour ruler alike — and the pan reads back through `warp.toTime`. The user's
// prayers are landmarks on it, dots in the colours their lines wear on the map, and while
// another hour is being looked at a small mark stays behind at the real one.
//
// The thumb/fill read shared values only (dragging → `prog`, idle → `follow`), never
// the JS `fraction` prop directly. That is what kills the drag-release snap-back: a
// scrub keeps the JS thread busy rebuilding the field, so a worklet that read the
// `fraction` it captured at render would, the instant the drag ends, paint a stale
// pre-drag value for several frames before the committed time ships from JS — the
// thumb flicking back to where the drag started, then forward again. `follow` mirrors
// `fraction` from an effect and stays on the UI thread, so the handoff is seamless.
export function SolarTimeline({
  dragging,
  styles,
  fraction,
  marks,
  coords,
  edges,
  dayStart,
  dayLength,
  onScrub,
  spokenTime,
  scheme,
  showNow = false,
}: {
  dragging: SharedValue<boolean>;
  styles: DockStyles;
  fraction: number;
  marks: DayMark[];
  /** The place whose sky the track shows. */
  coords: LatLng;
  /** Where its light changes: the map's own twilight there (lib/solar/twilight). */
  edges: TwilightEdges;
  dayStart: number;
  /** Real length of the viewed Stockholm day in ms — 23/24/25 h across DST. */
  dayLength: number;
  spokenTime: string;
  onScrub: (f: number) => void;
  scheme: ColorSchemeName;
  /** Another hour of today is on view: mark where the real one is. */
  showNow?: boolean;
}) {
  const [trackW, setTrackW] = useState(0);
  const rtl = I18nManager.isRTL;
  const direction = rtl ? -1 : 1;
  // Where each ruler hour actually falls in the viewed day. The EU switches at
  // 02:00/03:00 local, so by 03:00 a transition day has already gained or lost its whole
  // hour — every tick from 03 on carries the full delta, and 00 is the day's start by
  // definition. On an ordinary day the delta is 0 and these are three-hour intervals.
  // Each labelled hour carries its own fraction rather than living in a second array
  // read back by index at render. Two arrays walked by a shared `i` is a standing
  // invitation: if they ever fall out of step the read is `undefined`, `undefined *
  // trackW` is NaN, and a NaN `left` is a layout value React Native does not reject —
  // the ruler simply stops being where it says it is. One array, no index to keep
  // honest.
  const ticks = useMemo(() => {
    const dayHours = dayLength / 3_600_000;
    const shift = dayHours - 24;
    return HOUR_TICKS.map((hour) => ({
      hour,
      fraction: hour === 0 ? 0 : (hour + shift) / dayHours,
    }));
  }, [dayLength]);
  const markFractions = useMemo(() => marks.map((m) => m.fraction), [marks]);
  // Rebuilt once per viewed day (marks and length are memoised upstream), not per frame:
  // it integrates a density over 1024 samples, which is nothing once a day and would be
  // waste at 60 fps.
  const warp = useMemo(
    () => makeTimelineWarp(markFractions, dayLength),
    [markFractions, dayLength],
  );
  const { latitude, longitude } = coords;
  const sky = useMemo(() => ({
    backgroundImage: [{
      type: 'linear-gradient' as const,
      direction: rtl ? 'to left' : 'to right',
      colorStops: skyTrack(scheme, { latitude, longitude }, dayStart, dayLength, warp.toTime, edges),
    }],
  }), [scheme, latitude, longitude, dayStart, dayLength, warp, edges, rtl]);
  const skyOpacity = SKY_TRACK_OPACITY[scheme === 'dark' ? 'dark' : 'light'];
  /** Where the committed time sits ON THE TRACK. Every position in the render and every
   *  mount-time plain style reads this; `fraction` stays the time and is what goes back to
   *  the clock. Mixing the two up is the whole bug class this pair of names exists to stop. */
  const trackFraction = warp.toTrack(fraction);
  // Only seed the native transforms at mount. React commits for older clock
  // positions must never compete with the UI thread for the thumb or fill.
  const [initialTrack] = useState(trackFraction);
  /** The prayers' track positions, precomputed so the gesture — which lives in track space
   *  from end to end — never calls the JS-side warp from a worklet. */
  const markTracks = useMemo(
    () => markFractions.map((f) => warp.toTrack(f)),
    [markFractions, warp],
  );
  // Reconcile marks only when a prayer is crossed. A bit per key also
  // covers schedules where the printed order crosses midnight.
  const pastMask = markFractions.reduce((mask, f, i) => f <= fraction ? mask | (1 << i) : mask, 0);
  // Latest wins between the finger and the clock (lib/map/scrub-pipeline): at most one
  // position is on its way to JS; newer ones overwrite a single held slot on the UI thread.
  // Before, every step was its own scheduleOnRN, and behind a slow field rebuild they queued
  // up — the lines replayed positions the finger had already left and kept moving after it
  // stopped.
  const mailbox = useSharedValue<ScrubMailbox>(EMPTY_SCRUB_MAILBOX);
  // The gesture speaks track positions; the clock speaks time. One conversion at the
  // hand-off, on the JS thread — which is why the warp never has to be a worklet. The ack
  // goes back as soon as JS has TAKEN the position, not after a commit: a position that
  // changes nothing commits nothing, and an ack waiting for that commit would leave the
  // mailbox in flight for good, freezing the scrub.
  /** Dragged positions JS has taken and not yet seen come back as the clock's time. */
  const sentTracks = useRef<number[]>([]);
  function scrubToTrack(x: number): void {
    sentTracks.current.push(x);
    onScrub(warp.toTime(x));
    scheduleOnUI(ackScrubStep);
  }
  function offerScrubStep(x: number): void {
    'worklet';
    const step = offerScrub(mailbox.get(), x);
    // Stored before the hand-off: JS may answer before this worklet returns.
    mailbox.set(step.mailbox);
    if (step.send !== null) scheduleOnRN(scrubToTrack, step.send);
  }
  function ackScrubStep(): void {
    'worklet';
    const step = ackScrub(mailbox.get());
    mailbox.set(step.mailbox);
    if (step.send !== null) scheduleOnRN(scrubToTrack, step.send);
  }

  // `prog` is the finger position while dragging; `follow` is an eased mirror of the
  // committed time for every idle moment (live tick, tapped row, post-drag commit). The
  // gesture writes `prog`/`dragging`, and `follow` exactly once per drag, at release (see
  // onFinalize); the reconcile effect owns `follow` the rest of the time.
  // Both are TRACK positions, like everything else the UI thread touches here.
  const prog = useSharedValue(trackFraction);
  const follow = useSharedValue(trackFraction);
  const lastHaptic = useSharedValue(trackFraction);
  const mutedMark = useSharedValue<number | null>(null);
  const lastSent = useSharedValue(trackFraction);
  const grabOffset = useSharedValue(0);
  const touchStart = useSharedValue(0);
  const intent = useSharedValue<'pending' | 'drag' | 'ignore'>('pending');
  /** Where this drag took hold, so letting go without moving is a tap, not a drag. */
  const grabbedAt = useSharedValue(trackFraction);
  /** The thumb's grab swell, started from the gesture's edges rather than re-created by the
   *  style on every frame of the drag. */
  const thumbScale = useSharedValue(1);

  // The role was declared and then not honoured: an "adjustable" with no accessibilityValue
  // and no actions announces a control whose increment/decrement gestures do nothing and
  // whose position is never spoken — while the map it drives is itself hidden from assistive
  // tech. The value is the time being viewed; the steps walk the day's prayers, which are the
  // landmarks a listener is actually navigating between, and fall back to a quarter-hour past
  // the last one. Both go through the same `onScrub` the finger uses.
  const stepTime = useCallback(
    (dir: 1 | -1) => {
      const ordered = markFractions.filter(Number.isFinite).sort((a, b) => a - b);
      const epsilon = 1e-4;
      const landing =
        dir === 1
          ? ordered.find((f) => f > fraction + epsilon)
          : ordered.reverse().find((f) => f < fraction - epsilon);
      const target = landing ?? fraction + dir * (TIMELINE_STEP_MS / dayLength);
      const next = Math.max(0, Math.min(1, target));
      if (next === fraction) return;
      hapticSelection();
      onScrub(next);
    },
    [markFractions, fraction, dayLength, onScrub],
  );

  // Mirror the clock into `follow` (eased) whenever the prop moves. Easing makes a
  // tapped row time-travel legibly; more importantly the style reads `follow` (a
  // UI-thread value), never the JS `fraction` straight — under a scrub the JS thread
  // is busy rebuilding the field, so a worklet that captured `fraction` would hold a
  // stale, pre-drag value for several frames at drag-release and snap the thumb back
  // before the committed time lands. Written only here, so no worklet mutates it.
  useEffect(() => {
    // The gesture already positioned the thumb and hands it to follow on release, so a
    // dragged position coming back must not move it. Commits arrive in order: everything
    // sent before this one is settled too, and anything after it is still on its way.
    // Only the newest used to be recognised. Behind a slow field rebuild an older one
    // landed after the release and pulled the thumb back, and the newest, skipped as known,
    // left it there: the headline said 08:48 with the thumb at 16.
    const sent = sentTracks.current;
    const echo = sent.findIndex((x) => Math.abs(x - trackFraction) < 1e-8);
    if (echo >= 0) {
      sentTracks.current = sent.slice(echo + 1);
      if (echo === sent.length - 1) scheduleOnUI(settleThumb, trackFraction, follow, dragging);
      return;
    }
    follow.set(withTiming(trackFraction, { duration: motion.base }));
  }, [trackFraction, follow, dragging]);

  // The compiler memoises this config on what the worklets read (`trackW`, `markTracks`, the
  // shared values), so RNGH re-sends it to native only when the track itself changes — not on
  // every render mid-scrub — and the worklets still always see the current values.
  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      dragging.set(true);
      intent.set(trackW > 0 ? 'pending' : 'ignore');
      if (trackW <= 0) return;
      const x = scrubTrackX(e.x, trackW, rtl);
      const thumb = follow.get();
      touchStart.set(x);
      grabOffset.set(scrubGrabOffset(x, thumb * trackW));
      grabbedAt.set(thumb);
      prog.set(thumb);
      if (touchesThumb(x, thumb * trackW)) thumbScale.set(withSpring(THUMB_GRAB_SCALE, SPRING));
    },
    onUpdate: (e) => {
      if (trackW <= 0 || intent.get() === 'ignore') return;
      if (intent.get() === 'pending') {
        const dx = Math.abs(scrubTrackX(e.x, trackW, rtl) - touchStart.get());
        const dy = Math.abs(e.translationY);
        if (dy > SCRUB_SLOP && dy > dx) {
          intent.set('ignore');
          return;
        }
        if (dx <= SCRUB_SLOP) return;
        intent.set('drag');
        thumbScale.set(withSpring(THUMB_GRAB_SCALE, SPRING));
        scheduleOnRN(hapticGrab);
        const start = Math.max(0, Math.min(1, (touchStart.get() + grabOffset.get()) / trackW));
        grabbedAt.set(start);
        mutedMark.set(null);
        lastHaptic.set(start);
        lastSent.set(start);
        mailbox.set(beginScrub(mailbox.get()));
      }
      const x = scrubTrackX(e.x, trackW, rtl);
      const f = Math.max(0, Math.min(1, (x + grabOffset.get()) / trackW));
      prog.set(f);
      // Selection tick when the thumb sweeps past one of the day's prayers. Compared in
      // track space: `f` is where the finger is, and a prayer's place on the track is not
      // its fraction of the day any more.
      // Re-arm the same landmark after 4 dp of travel. Other prayers stay responsive.
      const muted = mutedMark.get();
      const previous = lastHaptic.get();
      if (muted !== null && Math.abs(previous - muted) * trackW >= 4) mutedMark.set(null);
      for (let i = 0; i < markTracks.length; i++) {
        const m = markTracks[i];
        if (m === undefined || m === mutedMark.get()) continue;
        if ((previous < m && f >= m) || (previous > m && f <= m)) {
          mutedMark.set(m);
          scheduleOnRN(hapticSelection);
          break;
        }
      }
      lastHaptic.set(f);
      // Throttle the JS field recompute; the thumb above stays at 60fps. The step is in
      // TRACK space (≈0.6 px), so the recompute cadence is tied to how far the finger has
      // travelled rather than to how much time passed under it — which is the whole point
      // of the warp: inside a prayer's well the same 0.6 px is a minute and a half, and a
      // step measured in day-fractions would have stopped updating exactly there.
      if (Math.abs(f - lastSent.get()) >= SCRUB_SEND_STEP) {
        lastSent.set(f);
        offerScrubStep(f);
      }
    },
    onFinalize: (event) => {
      if (!dragging.get()) return;
      dragging.set(false);
      thumbScale.set(withSpring(1, SPRING));
      if (trackW <= 0 || intent.get() === 'ignore') return;
      // Seek on release so brushing the rail vertically never freezes live time.
      if (intent.get() === 'pending') {
        if (event?.canceled || touchesThumb(touchStart.get(), grabbedAt.get() * trackW)) return;
        scheduleOnRN(hapticGrab);
        mailbox.set(beginScrub(mailbox.get()));
        prog.set(Math.max(0, Math.min(1, touchStart.get() / trackW)));
      }
      const f = prog.get();
      // The thumb stays where the finger left it. Handed back to `follow` as it stood, the
      // thumb jumped to the last COMMITTED time — still behind the finger while JS caught
      // up — and then glided forward again.
      follow.set(f);
      if (intent.get() === 'drag' && !event?.canceled && Math.abs(f - grabbedAt.get()) >= SCRUB_SEND_STEP) {
        scheduleOnRN(hapticRelease);
      }
      // Never dropped, only coalesced: the clock always ends on the finger's last position.
      offerScrubStep(f);
    },
  });

  // Dragging → the finger (`prog`, 60fps on the UI thread); idle → the eased clock
  // mirror (`follow`). Both are shared values, so neither is hostage to JS-thread lag
  // the way reading `fraction` here was. trackW is captured at render, so the thumb
  // repositions when the track lays out.
  //
  // Both move by TRANSFORM, never by `width`/`left`. Those are layout properties, and a
  // layout property animated on the UI thread costs a layout pass per frame (Reanimated's
  // performance guide: prefer transform/opacity over top/left/width, which "require an
  // additional step of layout recalculation on each animation frame") — paid here on every
  // frame of a drag, while the JS thread is already busy rebuilding the field. The fill is
  // a full-width bar slid left inside a clipping band (see trackFillClip), and the sky in it
  // is slid right again by as much, so the colours stay at their hours while the edge moves.
  const fillStyle = useAnimatedStyle(() => {
    const f = dragging.get() ? prog.get() : follow.get();
    return { transform: [{ translateX: direction * (f - 1) * trackW }] };
  });
  const fillSkyStyle = useAnimatedStyle(() => {
    const f = dragging.get() ? prog.get() : follow.get();
    return { transform: [{ translateX: direction * (1 - f) * trackW }] };
  });
  const thumbStyle = useAnimatedStyle(() => {
    const f = dragging.get() ? prog.get() : follow.get();
    return {
      transform: [
        { translateX: direction * (f * trackW - THUMB / 2) },
        { scale: thumbScale.get() },
      ],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <View
        style={styles.timelineTarget}
        accessible
        onLayout={(e) => setTrackW(Math.max(0, e.nativeEvent.layout.width - 2 * SCRUB_RADIUS))}
        accessibilityRole="adjustable"
        accessibilityLabel="Dagens tidslinje"
        accessibilityHint="Svep uppåt eller nedåt för att gå mellan bönetiderna."
        accessibilityValue={{ text: spokenTime }}
        accessibilityActions={TIMELINE_ACTIONS}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'increment') stepTime(1);
          else if (e.nativeEvent.actionName === 'decrement') stepTime(-1);
        }}
      >
        <View style={styles.trackBand}>
          <View style={[styles.trackBase, sky, { opacity: skyOpacity.ahead }]} />
          {/* Plain-style transform first so the freshly-mounted fill already spans to the
              live position; the animated style (which can apply a frame late on mount)
              then takes over. Without it the fill flashes empty — same mount glitch the
              thumb's plain transform below fixes. */}
          <View style={styles.trackFillClip} pointerEvents="none">
            <Animated.View
              style={[
                styles.trackFill,
                { transform: [{ translateX: direction * (initialTrack - 1) * trackW }] },
                fillStyle,
              ]}
            >
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  sky,
                  { opacity: skyOpacity.past, transform: [{ translateX: direction * (1 - initialTrack) * trackW }] },
                  fillSkyStyle,
                ]}
              />
            </Animated.View>
          </View>
          {showNow && trackW > 0 && (
            <NowMark styles={styles} trackW={trackW} place={(at) => warp.toTrack((at - dayStart) / dayLength)} />
          )}
          {/* Prayer landmarks sit on the axis as plain coloured dots — identical
              size and chrome for all six. The "next prayer" answer is already
              carried by the brass countdown above ("om 2t 40min"), so giving the
              same prayer a separate visual treatment on the timeline was
              redundant chrome. The past/future axis still reads: past prayers
              draw at full opacity, future ones soften. */}
          {trackW > 0 &&
            marks.map((m, i) => {
              const isPast = (pastMask & (1 << i)) !== 0;
              return (
                <Animated.View
                  key={m.key}
                  pointerEvents="none"
                  style={[
                    styles.mark,
                    { transitionProperty: 'opacity', transitionDuration: motion.fast },
                    {
                      position: 'absolute',
                      start: markTracks[i]! * trackW - PRAYER_DOT / 2,
                      backgroundColor: prayerColorFor(m.key, scheme),
                      opacity: isPast ? 1 : FUTURE_MARK_OPACITY[scheme],
                    },
                  ]}
                />
              );
            })}
          {/* Plain-style transform first so a freshly-mounted thumb is already at the
              live position; the animated style (which can apply a frame late on mount)
              then takes over and drives the drag. Without it the thumb flashes at 0. */}
          {trackW > 0 && (
            <Animated.View
              testID="timeline-thumb"
              pointerEvents="none"
              style={[
                styles.thumb,
                { transform: [{ translateX: direction * (initialTrack * trackW - THUMB / 2) }] },
                thumbStyle,
              ]}
            />
          )}
        </View>
        <View style={styles.ticks} pointerEvents="none">
          {trackW > 0 &&
            ticks.map(({ hour, fraction: tickFraction }) => hour % 6 !== 0 ? (
              <View
                key={hour}
                style={[styles.minorTick, { start: warp.toTrack(tickFraction) * trackW }]}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
            ) : (
              <Text
                key={hour}
                style={
                  hour === 0
                    ? [styles.tick, styles.tickStart]
                    : hour === 24
                      ? [styles.tick, styles.tickEnd]
                      : [styles.tick, { start: warp.toTrack(tickFraction) * trackW }]
                }
                accessibilityElementsHidden
                importantForAccessibility="no"
              >
                {String(hour).padStart(2, '0')}
              </Text>
            ))}
        </View>
      </View>
    </GestureDetector>
  );
}

/** The clock has caught up with the finger. The thumb is normally there already; setting it
 *  outright also stops whatever an earlier commit had started towards an older time. */
function settleThumb(x: number, follow: SharedValue<number>, dragging: SharedValue<boolean>): void {
  'worklet';
  if (dragging.get()) return;
  follow.set(Math.abs(follow.get() - x) < 1e-8 ? x : withTiming(x, { duration: motion.base }));
}

/** Where »nu« is while the thumb is somewhere else, so the way back can be seen. The clock of a
 *  preview stands still, so the mark keeps its own. */
function NowMark({ styles, trackW, place }: { styles: DockStyles; trackW: number; place: (at: number) => number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), LIVE_TICK_MS);
    return () => clearInterval(id);
  }, []);
  return (
    <Animated.View
      testID="timeline-now"
      pointerEvents="none"
      entering={FadeIn.duration(motion.base)}
      exiting={FadeOut.duration(motion.fast)}
      style={[styles.nowMark, { start: place(now) * trackW }]}
    />
  );
}
