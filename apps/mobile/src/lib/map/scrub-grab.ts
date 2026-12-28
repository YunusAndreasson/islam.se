export const SCRUB_RADIUS = 24;
export const SCRUB_SLOP = 6;

export function touchesThumb(touchX: number, thumbX: number): boolean {
  'worklet';
  return Math.abs(touchX - thumbX) <= SCRUB_RADIUS;
}

/** The gesture covers both gutters. Keep the signed distance past each end
 * until after applying the grab offset, so an outside grab moves immediately. */
export function scrubTrackX(x: number, trackWidth: number, rtl: boolean): number {
  'worklet';
  const position = x - SCRUB_RADIUS;
  return rtl ? trackWidth - position : position;
}

/** Preserve the finger-to-thumb offset inside a 48 dp grab target.
 * Outside it, the rail still supports directly selecting a time. */
export function scrubGrabOffset(touchX: number, thumbX: number): number {
  'worklet';
  return touchesThumb(touchX, thumbX) ? thumbX - touchX : 0;
}
