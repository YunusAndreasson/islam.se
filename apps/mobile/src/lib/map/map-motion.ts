// Whether the map is moving, also when nobody says that it has stopped.
//
// MapLibre on iOS cancels the move it is making as soon as a finger touches the map, and the
// React Native wrapper does not pass that ending on (MLRNMapView.m: a cancelled transition
// returns before `reactOnRegionDidChange`). A pan or a pinch is followed by an ending of its
// own. A tap is not: while the map leaned in before a prayer, one tap left the app believing
// that it moved until the next time it really did. The drawing clock then ran at the display's
// own pace, up to 120 times a second on an iPhone, with nothing on screen moving.
//
// So a move that has not produced a camera frame for a second is over. A finger that holds
// the map still in the middle of a pan ends it early, and its next frame begins it again.

export const QUIET_MS = 1000;
/** A timer this late was held up by a busy JS thread, and so were the camera's frames. */
const LATE_MS = 100;

export interface MapMotion {
  /** Be told when a move begins, and when one is over that never said so. */
  listen: (onMove: () => void, onQuiet: () => void) => () => void;
  /** The map says that it has begun to move. */
  begin: () => void;
  /** The camera has moved. */
  frame: () => void;
  /** The map says that it has stopped. */
  end: () => void;
}

export function mapMotion(): MapMotion {
  let onMove: (() => void) | undefined;
  let onQuiet: (() => void) | undefined;
  let state: 'still' | 'moving' | 'quiet' = 'still';
  let lastFrame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // One timer per move, not one per frame: it asks how old the last frame is when it fires.
  const watch = (ms: number) => {
    clearTimeout(timer);
    const due = performance.now() + ms;
    timer = setTimeout(() => {
      const now = performance.now();
      const left = lastFrame + QUIET_MS - now;
      if (left > 0 || now - due > LATE_MS) {
        watch(Math.max(left, LATE_MS));
        return;
      }
      state = 'quiet';
      onQuiet?.();
    }, ms);
  };
  const begin = () => {
    state = 'moving';
    lastFrame = performance.now();
    watch(QUIET_MS);
    onMove?.();
  };
  const end = () => {
    state = 'still';
    clearTimeout(timer);
  };
  return {
    listen: (moved, quiet) => {
      onMove = moved;
      onQuiet = quiet;
      return () => {
        end();
        onMove = onQuiet = undefined;
      };
    },
    begin,
    frame: () => {
      if (state === 'quiet') begin();
      lastFrame = performance.now();
    },
    end,
  };
}
