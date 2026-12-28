import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { createRef } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import { LiveFraction, type LiveFractionHandle } from '@/components/map/LiveFraction';
import type { Camera } from '@/lib/map/projection';

const DAY = 86_400_000;
const START = Date.UTC(2026, 11, 23);
const NOON = START + DAY / 2;
const STOCKHOLM: Camera = { lon: 18, lat: 59.3, zoom: 7, width: 400, height: 800 };
/** A meridian through the frame, and one in Finland. */
const line = (lon: number) => [{ polylines: [[[lon, 50], [lon, 70]]] as [number, number][][] }];

const clock = { fraction: 0.5, mode: 'live' as const, dayStart: START, dayLength: DAY };

beforeEach(() => {
  jest.useFakeTimers({ now: NOON });
});
afterEach(() => {
  jest.useRealTimers();
});

async function mount(props: Partial<Parameters<typeof LiveFraction>[0]> = {}) {
  const write = jest.fn<(value: unknown) => void>();
  const nowFraction = { value: 0, get: () => 0, set: write } as unknown as SharedValue<number>;
  const ref = createRef<LiveFractionHandle>();
  await render(<LiveFraction ref={ref} nowFraction={nowFraction} clock={clock} active lines={line(18)} {...props} />);
  return { ref, write };
}

/** How often the drawing clock is written to in ten seconds at rest. */
async function writesAtRest(lines: ReturnType<typeof line>, camera: Camera) {
  const { ref, write } = await mount({ lines });
  await act(() => ref.current!.resting(camera));
  write.mockClear();
  await act(() => { jest.advanceTimersByTime(10_000); });
  return write.mock.calls.length;
}

describe('the drawing clock', () => {
  it('starts at the instant it is', async () => {
    const { write } = await mount();
    expect(write.mock.calls[0]).toEqual([0.5]);
  });

  it('slows down at rest where no line is near, and only there', async () => {
    const near = await writesAtRest(line(18), STOCKHOLM);
    const far = await writesAtRest(line(25), STOCKHOLM);
    expect(far).toBe(5);
    expect(near).toBe(30);
  });

  it('goes back to the display\'s own pace when the map moves', async () => {
    const { ref, write } = await mount({ lines: line(25) });
    await act(() => ref.current!.resting(STOCKHOLM));
    await act(() => ref.current!.moving());
    // One sample and one glide to the next tick, and no timer after them.
    write.mockClear();
    await act(() => { jest.advanceTimersByTime(10_000); });
    expect(write).not.toHaveBeenCalled();
  });

  it('stands still on a chosen time, and is silent while nothing draws it', async () => {
    const chosen = await mount({ clock: { ...clock, mode: 'scrub', fraction: 0.25 } });
    expect(chosen.write.mock.calls).toEqual([[0.25]]);
    const hidden = await mount({ active: false });
    expect(hidden.write).not.toHaveBeenCalled();
  });
});
