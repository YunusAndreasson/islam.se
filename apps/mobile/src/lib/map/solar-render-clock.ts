import { worldSize } from './projection';

const SOLAR_DAY_MS = 86_400_000;
const MAX_LAG_MS = 500;
const MAX_DRIFT_PX = 0.35;
// Zoomed in to a town the line would have a new place in every frame a screen can show, and
// each of them redraws the whole canvas, sky included, for as long as the map is open: 120 a
// second on some iPhones. So 30 a second, more only where a step would pass MAX_STEP_PX, and
// never more than 60.
const SLOW_FRAME_MS = 33;
const FAST_FRAME_MS = 16;
const MAX_STEP_PX = 1;
const MAX_IDLE_MS = 2000;

/** At rest, a JS timer can advance the shared clock without keeping a display
 * link running. Reserve some of the subpixel budget for sampling below. At
 * close zooms use the UI-thread glide (zero) instead of frequent JS wakeups.
 *
 * All of that is for a line's sake. With none near the frame (`lineNear`, from
 * lineNearView) only the wash moves with the clock, and two seconds of it cannot
 * be seen at any zoom. */
export function idleSolarInterval(zoom: number, lineNear = true): number {
  if (!lineNear) return MAX_IDLE_MS;
  const ms = Math.min(MAX_IDLE_MS, 0.25 * SOLAR_DAY_MS / worldSize(zoom));
  return ms >= 100 ? Math.floor(ms) : 0;
}

/** From here on a change of instant is a jump, not the clock moving: the sky, the lines and the
 *  pills cross over to the new one instead of being put there. */
export const JUMP_MS = 10 * 60_000;

/** How far apart two instants are on the clock face, whatever their dates: midnight moves the day
 *  under the drawing clock, and the sky a day away is the same sky. */
export function clockGap(ms: number): number {
  'worklet';
  const apart = Math.abs(ms) % SOLAR_DAY_MS;
  return Math.min(apart, SOLAR_DAY_MS - apart);
}

/** Sample the live drawing clock, without changing prayer times or the actual clock.
 *
 * A stationary national map moves much less than one pixel per second. Sending its
 * shader and paths a new instant every frame spends GPU work on invisible changes.
 * This primitive stays equal between samples, letting Reanimated skip those updates.
 * At closer zooms the cadence rises, to a limit. Direct manipulation always uses the
 * exact instant.
 */
export function solarRenderInstant(
  nowMs: number,
  dayStart: number,
  zoom: number,
  preview: boolean,
): number {
  'worklet';
  if (preview || nowMs <= dayStart) return nowMs;
  const msPerPx = SOLAR_DAY_MS / worldSize(zoom);
  const interval = Math.max(
    Math.min(MAX_LAG_MS, MAX_DRIFT_PX * msPerPx),
    Math.min(SLOW_FRAME_MS, MAX_STEP_PX * msPerPx),
    FAST_FRAME_MS,
  );
  // An epoch-aligned bucket can precede midnight, especially on a DST day. Never
  // let the new day's drawing sample use the previous day's solar parameters.
  return Math.max(dayStart, Math.floor(nowMs / interval) * interval);
}
