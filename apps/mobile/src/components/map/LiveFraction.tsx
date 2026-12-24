// The drawing clock: the one owner of `nowFraction`, the instant the map's wash, lines and
// timeline are drawn at. It draws nothing itself.
//
// A component of its own, told about the camera through its ref, because how it advances
// changes with every gesture: on the display's own clock while the map moves, on a slow timer
// once it rests. As state in the map screen that re-rendered the whole screen on the first
// frame of every pan and again as it settled.
import { type Ref, useEffect, useImperativeHandle, useState } from 'react';
import { cancelAnimation, Easing, ReduceMotion, type SharedValue, withTiming } from 'react-native-reanimated';

import { lineNearView } from '@/lib/map/line-geometry';
import type { Camera } from '@/lib/map/projection';
import { idleSolarInterval } from '@/lib/map/solar-render-clock';
import { LIVE_TICK_MS, type SolarClock } from '@/lib/solar/useSolarClock';

export interface LiveFractionHandle {
  /** The map has begun to move. */
  moving: () => void;
  /** The map has come to rest under this camera. */
  resting: (camera: Camera) => void;
}

export function LiveFraction({ nowFraction, clock, active, lines, ref }: {
  nowFraction: SharedValue<number>;
  clock: Pick<SolarClock, 'fraction' | 'mode' | 'dayStart' | 'dayLength'>;
  /** False while nothing on screen is drawn at the live instant. */
  active: boolean;
  lines: Parameters<typeof lineNearView>[0];
  ref: Ref<LiveFractionHandle>;
}) {
  const [rest, setRest] = useState<Camera | null>(null);
  useImperativeHandle(ref, () => ({ moving: () => setRest(null), resting: setRest }), []);

  const { fraction, mode, dayStart, dayLength } = clock;
  // Asked again when the lines are traced anew, since that is how one drifts into the frame.
  const interval = rest ? idleSolarInterval(rest.zoom, lineNearView(lines, rest)) : 0;

  useEffect(() => {
    if (!active) return;
    if (mode !== 'live') {
      nowFraction.set(fraction);
      return;
    }
    // Read wall time on each sample so a delayed timer never accumulates drift.
    // Only the drawing clock changes here. Prayer calculations stay on useSolarClock.
    const sample = () => Math.min(1, Math.max(0, (Date.now() - dayStart) / dayLength));
    nowFraction.set(sample());
    if (interval) {
      const timer = setInterval(() => nowFraction.set(sample()), interval);
      return () => clearInterval(timer);
    }
    // While moving or zoomed in, start at the actual instant even when a
    // gesture begins halfway through the current 30-second clock tick.
    const target = Math.min(1, fraction + LIVE_TICK_MS / dayLength);
    const remaining = dayStart + target * dayLength - Date.now();
    if (remaining <= 0) return;
    nowFraction.set(withTiming(target, {
      duration: remaining,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.Never,
    }));
    return () => cancelAnimation(nowFraction);
  }, [fraction, mode, dayStart, dayLength, active, nowFraction, interval]);

  return null;
}
