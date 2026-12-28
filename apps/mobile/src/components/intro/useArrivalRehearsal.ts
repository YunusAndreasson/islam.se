// The lesson's one movement: the last minutes before a prayer, played once.
//
// The map draws a prayer as a line, and the line is where that prayer is beginning. Said in
// words that is a definition; watched, it is obvious. So the first run shows the reader their
// own next prayer arriving: the map is set some minutes before it, and those minutes are
// played back in a couple of seconds while the line crosses the last stretch to their town.
//
// This owns only the clock of that playback: how long before the prayer the map is drawn.
// It keeps it twice. `glide` is that lead on the UI thread, eased by Reanimated: the map's
// line and light follow it frame by frame under a contour traced once, so the movement is
// smooth however busy JS is. `lead` is the same lead as React state, a few times a second,
// for the one thing that is text (the minute on the line's label). Nothing here touches the
// reader's real clock, their prayer times or their reminders.
import { useEffect, useEffectEvent, useState } from 'react';
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated';

/** How far ahead of the prayer the playback starts. Long enough for the line to be visibly
 *  somewhere else (a Ẓuhr line covers about 130 km in this time at Stockholm's latitude),
 *  short enough that it is still on screen at the zoom the lesson is shown at. */
export const REHEARSAL_LEAD_MS = 8 * 60_000;
/** How long the playback takes. */
export const REHEARSAL_MS = 2600;
/** The pause before it starts on its own, so the camera has come to rest first. */
const SETTLE_MS = 500;
/** How often the minute on the map's label is counted on. Only that text is driven from
 *  here; the line itself travels on the UI thread (`glide`). */
const TEXT_MS = 90;

type Phase = 'idle' | 'playing' | 'arrived';

// Slow out of the start, slow into the town: the arrival is the part to be seen. The same
// curve as Easing.inOut(Easing.quad), which `glide` runs on.
const ease = (p: number): number => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/**
 * @param target The prayer's instant (ms epoch), or null when there is none to show.
 * @param ready The map can show it: the camera has settled on the town and the line exists.
 * @param animate False under Reduce Motion or when there is no line to move; the map then
 *   simply stands at the prayer's instant.
 * @param onArrive Called when a playback reaches the prayer, never for a still.
 */
export function useArrivalRehearsal(target: number | null, ready: boolean, animate: boolean, onArrive: () => void) {
  const [run, setRun] = useState({ target, phase: 'idle' as Phase, lead: REHEARSAL_LEAD_MS, play: 0 });
  // Another prayer: start over.
  if (run.target !== target) setRun({ target, phase: 'idle', lead: REHEARSAL_LEAD_MS, play: run.play });
  const arrived = useEffectEvent(onArrive);
  const waiting = animate && ready && target != null && run.phase === 'idle';

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setRun(r => ({ ...r, phase: 'playing', play: r.play + 1 })), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  // The same lead, where the drawing reads it.
  const glide = useSharedValue(animate ? REHEARSAL_LEAD_MS : 0);
  const resting = !animate ? 0 : run.phase === 'idle' ? REHEARSAL_LEAD_MS : null;
  useEffect(() => {
    if (resting != null) glide.set(resting);
  }, [resting, run.target, glide]);

  const playing = run.phase === 'playing';
  useEffect(() => {
    if (!playing) return;
    glide.set(REHEARSAL_LEAD_MS);
    glide.set(withTiming(0, { duration: REHEARSAL_MS, easing: Easing.inOut(Easing.quad) }));
    const start = performance.now();
    const text = setInterval(() => {
      const progress = Math.min(1, (performance.now() - start) / REHEARSAL_MS);
      setRun(r => (r.phase === 'playing' ? { ...r, lead: REHEARSAL_LEAD_MS * (1 - ease(progress)) } : r));
    }, TEXT_MS);
    const done = setTimeout(() => {
      clearInterval(text);
      setRun(r => ({ ...r, phase: 'arrived', lead: 0 }));
      arrived();
    }, REHEARSAL_MS);
    return () => { clearInterval(text); clearTimeout(done); };
  }, [playing, run.play, glide]);

  // Nothing to move: the map stands at the prayer's instant as soon as it can be shown.
  if (!animate) return { phase: (ready && target != null ? 'arrived' : 'idle') as Phase, lead: 0, glide, moves: false, replay: () => {} };
  return {
    phase: run.phase,
    /** Milliseconds before the prayer that the map should be drawn at. */
    lead: run.lead,
    /** The same, on the UI thread: what the map's line and light are drawn at. */
    glide,
    /** Whether there is a playback at all; a still has nothing to show again. */
    moves: true,
    /** Play it again from the start. */
    replay: () => {
      if (target != null) setRun(r => ({ ...r, phase: 'playing', lead: REHEARSAL_LEAD_MS, play: r.play + 1 }));
    },
  };
}

export type ArrivalRehearsal = ReturnType<typeof useArrivalRehearsal>;
