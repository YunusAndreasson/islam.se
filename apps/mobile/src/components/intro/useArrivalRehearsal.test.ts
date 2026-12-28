// The playback of a prayer's last minutes: it starts on its own once the map can show it,
// runs once, ends exactly on the prayer, and can be asked for again.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';

import { REHEARSAL_LEAD_MS, REHEARSAL_MS, useArrivalRehearsal } from './useArrivalRehearsal';

const AT = Date.UTC(2026, 11, 20, 12, 20);

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

const run = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

async function mount(initial: { target: number | null; ready: boolean; animate: boolean }) {
  const onArrive = jest.fn();
  const hook = await renderHook(
    ({ target, ready, animate }: typeof initial) => useArrivalRehearsal(target, ready, animate, onArrive),
    { initialProps: initial },
  );
  return { ...hook, onArrive };
}

describe('useArrivalRehearsal', () => {
  it('waits, some minutes before the prayer, until the map is ready', async () => {
    const { result, onArrive } = await mount({ target: AT, ready: false, animate: true });
    await run(5000);
    expect(result.current.phase).toBe('idle');
    expect(result.current.lead).toBe(REHEARSAL_LEAD_MS);
    expect(onArrive).not.toHaveBeenCalled();
  });

  it('plays once the map is ready and ends exactly on the prayer', async () => {
    const { result, rerender, onArrive } = await mount({ target: AT, ready: false, animate: true });
    await rerender({ target: AT, ready: true, animate: true });
    await run(600);
    expect(result.current.phase).toBe('playing');
    await run(REHEARSAL_MS / 2);
    expect(result.current.lead).toBeGreaterThan(0);
    expect(result.current.lead).toBeLessThan(REHEARSAL_LEAD_MS);
    await run(REHEARSAL_MS);
    expect(result.current.phase).toBe('arrived');
    expect(result.current.lead).toBe(0);
    expect(onArrive).toHaveBeenCalledTimes(1);
    await run(10_000);
    expect(onArrive).toHaveBeenCalledTimes(1);
  });

  it('only ever moves toward the prayer', async () => {
    const { result } = await mount({ target: AT, ready: true, animate: true });
    await run(600);
    let last = result.current.lead;
    for (let i = 0; i < 40; i++) {
      await run(80);
      expect(result.current.lead).toBeLessThanOrEqual(last);
      last = result.current.lead;
    }
    expect(last).toBe(0);
  });

  it('plays again when asked', async () => {
    const { result, onArrive } = await mount({ target: AT, ready: true, animate: true });
    await run(600);
    await run(REHEARSAL_MS + 200);
    expect(result.current.phase).toBe('arrived');
    await act(() => { result.current.replay(); });
    expect(result.current.phase).toBe('playing');
    expect(result.current.lead).toBe(REHEARSAL_LEAD_MS);
    await run(REHEARSAL_MS + 200);
    expect(result.current.phase).toBe('arrived');
    expect(onArrive).toHaveBeenCalledTimes(2);
  });

  it('starts over for another prayer', async () => {
    const { result, rerender } = await mount({ target: AT, ready: true, animate: true });
    await run(600);
    await run(REHEARSAL_MS + 200);
    await rerender({ target: AT + 3 * 3_600_000, ready: false, animate: true });
    expect(result.current.phase).toBe('idle');
    expect(result.current.lead).toBe(REHEARSAL_LEAD_MS);
  });

  it('stands at the prayer without moving when there is nothing to animate', async () => {
    // Reduce Motion, or a prayer whose line does not exist this far north.
    const { result, rerender, onArrive } = await mount({ target: AT, ready: false, animate: false });
    expect(result.current.lead).toBe(0);
    expect(result.current.phase).toBe('idle');
    await rerender({ target: AT, ready: true, animate: false });
    expect(result.current.phase).toBe('arrived');
    expect(result.current.moves).toBe(false);
    await act(() => { result.current.replay(); });
    await run(5000);
    expect(result.current.lead).toBe(0);
    expect(onArrive).not.toHaveBeenCalled();
  });

  it('shows nothing to rehearse without a prayer', async () => {
    const { result } = await mount({ target: null, ready: true, animate: true });
    await run(5000);
    expect(result.current.phase).toBe('idle');
  });
});
