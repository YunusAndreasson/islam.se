import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { mapMotion, QUIET_MS } from './map-motion';

const onMove = jest.fn();
const onQuiet = jest.fn();
function listening() {
  const motion = mapMotion();
  motion.listen(onMove, onQuiet);
  return motion;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('whether the map is moving', () => {
  it('leaves a move that ends by itself alone', () => {
    const motion = listening();
    motion.begin();
    motion.end();
    jest.advanceTimersByTime(10 * QUIET_MS);
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onQuiet).not.toHaveBeenCalled();
  });

  // iOS: a tap cancels the lean, and no ending is reported.
  it('ends a move that was cancelled without a word, once', () => {
    const motion = listening();
    motion.begin();
    for (let i = 0; i < 90; i++) {
      jest.advanceTimersByTime(16);
      motion.frame();
    }
    jest.advanceTimersByTime(QUIET_MS - 1);
    expect(onQuiet).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onQuiet).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(10 * QUIET_MS);
    expect(onQuiet).toHaveBeenCalledTimes(1);
  });

  it('begins again when a finger that held the map still moves on', () => {
    const motion = listening();
    motion.begin();
    jest.advanceTimersByTime(QUIET_MS);
    motion.frame();
    motion.frame();
    expect(onMove).toHaveBeenCalledTimes(2);
    motion.end();
    // A last frame that arrives after the ending is not a new move.
    motion.frame();
    expect(onMove).toHaveBeenCalledTimes(2);
  });

  it('says nothing to a screen that is gone', () => {
    const motion = mapMotion();
    const leave = motion.listen(onMove, onQuiet);
    motion.begin();
    leave();
    jest.advanceTimersByTime(10 * QUIET_MS);
    motion.begin();
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onQuiet).not.toHaveBeenCalled();
  });

  it('waits for the frames a busy JS thread has held up', () => {
    const motion = listening();
    const clock = jest.spyOn(performance, 'now');
    clock.mockReturnValue(0);
    motion.begin();
    // The timer comes 600 ms late, and the frames of those 1.6 s are queued behind it.
    clock.mockReturnValue(1600);
    jest.advanceTimersByTime(QUIET_MS);
    expect(onQuiet).not.toHaveBeenCalled();
    motion.frame();
    motion.end();
    jest.advanceTimersByTime(10 * QUIET_MS);
    expect(onQuiet).not.toHaveBeenCalled();
    clock.mockRestore();
  });
});
