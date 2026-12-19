// ⚠️ THE ONE THING THIS FILE EXISTS FOR: every instrument in the app shares ONE
// `watchHeadingAsync` subscription.
//
// Two concurrent heading watches on Android starve each other — NEITHER delivers events,
// silently, with no error and no warning. The map carries two instruments side by side (the
// qibla compass and the Moon disc), so the day the second one was given its own subscription,
// both went dead and reported "kompassen är inte tillgänglig" on a phone whose compass was
// working fine. It took an emulator to find; typecheck, lint and 1102 unit tests all passed
// over it, because every one of them mounts a single consumer.
//
// So this asserts the *call count*, which is the only observable that would have caught it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { PermissionStatus } from 'expo-modules-core';
import { AppState, type AppStateStatus, Text } from 'react-native';

import { withTiming } from 'react-native-reanimated';
import { analytics } from '@/lib/analytics';
import { useAim } from '@/lib/useAim';

jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual<typeof import('react-native-reanimated')>('react-native-reanimated');
  return { ...actual, __esModule: true, default: actual.default, withTiming: jest.fn(actual.withTiming) };
});

/** A minimal consumer: mounts the hook and renders whatever the band says. */
function Instrument({ bearing, active = true }: { bearing: number; active?: boolean }) {
  const { status, noCompass } = useAim({ active, request: false, bearing });
  return <Text>{noCompass ? 'no compass' : status.aligned ? 'aimed' : 'searching'}</Text>;
}

describe('useAim — one sensor, many instruments', () => {
  let emit: ((h: { trueHeading: number; magHeading: number; accuracy: number }) => void) | null;
  let removed: number;

  beforeEach(() => {
    emit = null;
    removed = 0;
    jest.clearAllMocks();
    jest.mocked(Location.watchHeadingAsync).mockReset();
    jest.mocked(Location.watchHeadingAsync).mockImplementation((async (cb: never) => {
      emit = cb;
      return {
        remove: () => {
          removed += 1;
          emit = null;
        },
      };
    }) as never);
    jest.mocked(Location.getForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'granted', granted: true })) as never);
  });

  afterEach(() => {
    jest.mocked(Location.watchHeadingAsync).mockReset();
  });

  it('opens the sensor ONCE for two instruments, and feeds both', async () => {
    // 0° and 90°: one consumer is aimed, the other is not, off the same reading. If they were
    // sharing state rather than sharing a subscription, both would say the same thing.
    const view = await render(
      <>
        <Instrument bearing={0} />
        <Instrument bearing={90} />
      </>,
    );
    await waitFor(() => expect(emit).not.toBeNull());

    expect(jest.mocked(Location.watchHeadingAsync)).toHaveBeenCalledTimes(1);

    await act(async () => {
      emit?.({ trueHeading: 0, magHeading: 0, accuracy: 3 });
    });
    expect(view.getByText('aimed')).toBeTruthy();
    expect(view.getByText('searching')).toBeTruthy();
  });

  it('animates only the visible compass arrow for two home instruments', async () => {
    const view = await renderHook(() => ({
      compass: useAim({ active: true, request: false, bearing: 60, output: 'arrow' }),
      moon: useAim({ active: true, request: false, bearing: 90, output: 'status' }),
    }));
    jest.mocked(withTiming).mockClear();
    await act(async () => {
      for (let degree = 1; degree <= 60; degree++) {
        emit?.({ trueHeading: degree, magHeading: degree, accuracy: 3 });
      }
    });
    expect(view.result.current.compass.status.aligned).toBe(true);
    expect(view.result.current.moon.status.aligned).toBe(false);
    expect(withTiming).toHaveBeenCalledTimes(60);
  });

  it('updates the lock when the target moves while the phone is still', async () => {
    // A GPS fix or the Moon's movement can change the target between sensor events.
    // Reopening the watch here would discard calibration and the phone's last heading.
    const view = await render(<Instrument bearing={0} />);
    await act(async () => { emit?.({ trueHeading: 0, magHeading: 0, accuracy: 3 }); });
    expect(view.getByText('aimed')).toBeTruthy();

    await view.rerender(<Instrument bearing={90} />);
    expect(view.getByText('searching')).toBeTruthy();
    await act(async () => { emit?.({ trueHeading: 90, magHeading: 90, accuracy: 3 }); });
    expect(view.getByText('aimed')).toBeTruthy();
    expect(Location.watchHeadingAsync).toHaveBeenCalledTimes(1);
    expect(removed).toBe(0);
  });

  it('withdraws a failed compass reading and restores both instruments on a fresh watch', async () => {
    // Expo can end the heading stream after its setup promise has resolved. The old
    // lock stayed on screen and was replayed to the next instrument that opened.
    function Pair({ second = false }: { second?: boolean }) {
      return <><Instrument bearing={0} />{second && <Instrument bearing={0} />}</>;
    }
    const view = await render(<Pair />);
    await act(async () => { emit?.({ trueHeading: 0, magHeading: 0, accuracy: 3 }); });
    expect(view.getByText('aimed')).toBeTruthy();
    const onError = jest.mocked(Location.watchHeadingAsync).mock.calls[0]?.[1];
    if (!onError) throw new Error('An ended heading stream must withdraw the last compass lock.');
    await act(async () => { onError('heading stream ended'); });
    expect(view.getByText('no compass')).toBeTruthy();
    expect(view.queryByText('aimed')).toBeNull();

    await view.rerender(<Pair second />);
    expect(view.queryByText('aimed')).toBeNull();
    expect(removed).toBe(1);
    expect(Location.watchHeadingAsync).toHaveBeenCalledTimes(2);
    await act(async () => { emit?.({ trueHeading: 0, magHeading: 0, accuracy: 3 }); });
    expect(view.getAllByText('aimed')).toHaveLength(2);
  });

  it('withdraws the map needle after permission is revoked and waits for a fresh heading on grant', async () => {
    // The map uses hasReading to draw its arrow. Keeping it through a confirmed
    // permission loss left the arrow pointing where the phone was facing before blur.
    const view = await renderHook(({ active }: { active: boolean }) =>
      useAim({ active, request: false, bearing: 90 }), { initialProps: { active: true } });
    await act(async () => { emit?.({ trueHeading: 90, magHeading: 90, accuracy: 3 }); });
    expect(view.result.current.hasReading).toBe(true);
    await view.rerender({ active: false });
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValueOnce({
      granted: false, canAskAgain: false, status: PermissionStatus.DENIED, expires: 'never',
    });
    await view.rerender({ active: true });
    expect(view.result.current.permissionDenied).toBe(true);
    expect(view.result.current.hasReading).toBe(false);
    await view.rerender({ active: false });
    await view.rerender({ active: true });
    expect(view.result.current.permissionDenied).toBe(false);
    expect(view.result.current.hasReading).toBe(false);
    await act(async () => { emit?.({ trueHeading: 180, magHeading: 180, accuracy: 3 }); });
    expect(view.result.current.hasReading).toBe(true);
  });

  it('rechecks permission silently after system settings and drops a stale lock in background', async () => {
    const initial = AppState.currentState;
    const listeners = new Set<(state: AppStateStatus) => void>();
    jest.spyOn(AppState, 'addEventListener').mockImplementationOnce((_, listener) => {
      listeners.add(listener);
      return { remove() { listeners.delete(listener); } };
    });
    const transition = (state: AppStateStatus) => act(() => {
      AppState.currentState = state;
      listeners.forEach(fn => fn(state));
    });
    try {
      AppState.currentState = 'active';
      jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValueOnce({
        granted: false, canAskAgain: false, status: PermissionStatus.DENIED, expires: 'never',
      });
      const view = await renderHook(() => useAim({ active: true, request: false, bearing: 90 }));
      expect(view.result.current.permissionDenied).toBe(true);
      await transition('background');
      await transition('active');
      expect(view.result.current.permissionDenied).toBe(false);
      expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
      await act(async () => { emit?.({ trueHeading: 90, magHeading: 90, accuracy: 3 }); });
      expect(view.result.current.status.aligned).toBe(true);
      await transition('background');
      expect(removed).toBe(1);
      expect(view.result.current.status.aligned).toBe(false);
      await view.unmount();
      expect(listeners.size).toBe(0);
    } finally {
      AppState.currentState = initial;
    }
  });

  it('drops a reading from an opening watch when all instruments leave', async () => {
    let finish!: (subscription: Location.LocationSubscription) => void;
    jest.mocked(Location.watchHeadingAsync).mockImplementationOnce(callback => {
      emit = callback;
      return new Promise(resolve => { finish = resolve; });
    });
    const view = await render(<Instrument bearing={0} />);
    await act(async () => { emit?.({ trueHeading: 0, magHeading: 0, accuracy: 3 }); });
    await view.rerender(<Instrument bearing={0} active={false} />);
    await view.rerender(<Instrument bearing={0} />);
    await act(async () => { finish({ remove() { removed++; } }); });
    expect(view.getByText('searching')).toBeTruthy();
    await view.unmount();
    expect(removed).toBe(1);
  });

  it('keeps the sensor open while any instrument is still listening', async () => {
    const view = await render(
      <>
        <Instrument bearing={0} />
        <Instrument bearing={90} />
      </>,
    );
    await waitFor(() => expect(emit).not.toBeNull());

    // One goes: the watch must stay, or the surviving instrument dies with it.
    await view.rerender(<Instrument bearing={0} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(removed).toBe(0);
    expect(emit).not.toBeNull();

    // The last one goes: now the sensor is released, so the magnetometer is not left running
    // behind a screen nobody is looking at.
    await view.unmount();
    await waitFor(() => expect(removed).toBe(1));
  });

  it('re-opens after the last instrument has left', async () => {
    const first = await render(<Instrument bearing={0} />);
    await waitFor(() => expect(emit).not.toBeNull());
    await first.unmount();
    await waitFor(() => expect(removed).toBe(1));

    const second = await render(<Instrument bearing={0} />);
    await waitFor(() => expect(emit).not.toBeNull());
    expect(jest.mocked(Location.watchHeadingAsync)).toHaveBeenCalledTimes(2);
    await second.unmount();
  });

  it('hands a joining instrument the reading the sensor has already given', async () => {
    // ⚠️ THE SECOND INSTRUMENT MUST NOT START BLIND. expo-location emits only when the field
    // MOVES, so a joiner attaching to a running watch hears nothing at all while the phone is
    // held still — which is the posture a reader is in when they open the Qibla sheet from the
    // map. Without the replay it would arm its no-event timeout and print "Ingen kompass på den
    // här enheten" over a map whose compass disc was reading the sensor moments earlier.
    // The shape stays constant so React keeps the FIRST instrument mounted — swapping a bare
    // element for a fragment remounts the lot, which empties the listener set and closes the
    // very watch the joiner is supposed to be joining.
    function Pair({ second }: { second: boolean }) {
      return (
        <>
          <Instrument bearing={0} />
          {second ? <Instrument bearing={0} /> : null}
        </>
      );
    }
    const view = await render(<Pair second={false} />);
    await waitFor(() => expect(emit).not.toBeNull());
    await act(async () => {
      emit?.({ trueHeading: 0, magHeading: 0, accuracy: 3 });
    });
    expect(view.getByText('aimed')).toBeTruthy();

    // A second instrument arrives, and the sensor stays silent from here on.
    await view.rerender(<Pair second />);
    // Flushed, not polled. The joiner's whole path — permission check, addHeadingListener,
    // the replay — is a chain of already-resolved promises, so one act() drains it exactly.
    // `waitFor` polls on a 50 ms timer against a 1 s budget instead, and on a loaded machine
    // (the full suite runs 94 files across 8 workers) the event loop is starved past that
    // budget: this test failed roughly one run in two under `nproc` busy loops, on a
    // replay that had in fact already happened.
    await act(async () => {});
    expect(view.getAllByText('aimed')).toHaveLength(2);
    expect(jest.mocked(Location.watchHeadingAsync)).toHaveBeenCalledTimes(1);
  });

  it('forgets the last reading once the sensor is released', async () => {
    // Otherwise a bearing from a previous session is replayed into a new one — a direction
    // taken from wherever the phone was pointing minutes ago, presented as current.
    const first = await render(<Instrument bearing={0} />);
    await waitFor(() => expect(emit).not.toBeNull());
    await act(async () => {
      emit?.({ trueHeading: 0, magHeading: 0, accuracy: 3 });
    });
    expect(first.getByText('aimed')).toBeTruthy();
    await first.unmount();
    await waitFor(() => expect(removed).toBe(1));

    const second = await render(<Instrument bearing={0} />);
    await waitFor(() => expect(emit).not.toBeNull());
    expect(second.getByText('searching')).toBeTruthy();
    await second.unmount();
  });

  it('ignores callbacks from a closed watch and unavailable headings', async () => {
    const view = await render(<Instrument bearing={0} />);
    const [oldHeading, oldError] = jest.mocked(Location.watchHeadingAsync).mock.calls[0]!;
    await view.rerender(<Instrument bearing={0} active={false} />);
    await view.rerender(<Instrument bearing={0} />);
    await act(async () => { oldHeading({ trueHeading: 0, magHeading: 0, accuracy: 3 }); });
    expect(view.getByText('searching')).toBeTruthy();
    await act(async () => { emit?.({ trueHeading: -1, magHeading: -1, accuracy: 3 }); });
    expect(view.getByText('searching')).toBeTruthy();
    await act(async () => { emit?.({ trueHeading: 0, magHeading: 0, accuracy: 3 }); });
    await act(async () => { oldError?.('old watch closed'); });
    expect(view.getByText('aimed')).toBeTruthy();
  });

  it('takes the listener back out when the sensor refuses to open', async () => {
    // A rejected watch used to leave the listener in the shared set for the life of the
    // process: `listeners.size` could never reach 0 again, so the watch a LATER consumer
    // opened was never released and the magnetometer ran behind every screen from then on.
    jest.mocked(Location.watchHeadingAsync).mockReset();
    jest
      .mocked(Location.watchHeadingAsync)
      .mockImplementation((async () => {
        throw new Error('no magnetometer');
      }) as never);
    const failed = await render(<Instrument bearing={0} />);
    await act(async () => {
      await Promise.resolve();
    });
    await failed.unmount();

    // A healthy consumer now opens the watch — and releasing it must actually close it.
    jest.mocked(Location.watchHeadingAsync).mockImplementation((async (cb: never) => {
      emit = cb;
      return { remove: () => { removed += 1; } };
    }) as never);
    const healthy = await render(<Instrument bearing={0} />);
    await waitFor(() => expect(emit).not.toBeNull());
    await healthy.unmount();
    await waitFor(() => expect(removed).toBe(1));
  });

  it('asks again on every press, because Android grants two refusals', async () => {
    // `askPermission` is a call and not a flag for exactly this: a boolean would be already
    // true on the second press, re-run no effect and raise no dialog, leaving the reader
    // pressing a control that visibly does nothing.
    jest.mocked(Location.requestForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'denied', granted: false, canAskAgain: true })) as never);
    jest.mocked(Location.getForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'denied', granted: false, canAskAgain: true })) as never);

    // Pressed through a real control, the way the screens call it.
    function Asker({ active = true }: { active?: boolean }) {
      const { askPermission } = useAim({ active, request: false, bearing: 0 });
      return (
        <Text accessibilityRole="button" onPress={askPermission}>
          ask
        </Text>
      );
    }
    const view = await render(<Asker />);
    await act(async () => {
      await Promise.resolve();
    });
    // The silent check only; no dialog was raised by landing here.
    expect(jest.mocked(Location.requestForegroundPermissionsAsync)).not.toHaveBeenCalled();

    for (const expected of [1, 2, 3]) {
      await act(async () => {
        await fireEvent.press(view.getByText('ask'));
      });
      await waitFor(() =>
        expect(jest.mocked(Location.requestForegroundPermissionsAsync)).toHaveBeenCalledTimes(expected),
      );
    }
    await view.rerender(<Asker active={false} />);
    await view.rerender(<Asker />);
    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(3);
  });

  // Qibla asks for location the moment it opens, with no soft ask, so it is the one
  // instrument that reports its asks. A visit with the permission already held asked
  // nothing anyone saw, and must not be counted as an ask.
  it('reports Qibla\'s asks only while the permission is missing, and the dialog only when it appears', async () => {
    const track = jest.spyOn(analytics, 'track').mockResolvedValue(undefined);
    function Qibla() {
      useAim({ active: true, request: true, bearing: 0, permissionSource: 'qibla' });
      return null;
    }
    jest.mocked(Location.requestForegroundPermissionsAsync).mockReset();
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'granted', granted: true, canAskAgain: true })) as never);

    const granted = await render(<Qibla />);
    await act(async () => {
      await Promise.resolve();
    });
    await granted.unmount();
    expect(track).not.toHaveBeenCalled();

    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'undetermined', granted: false, canAskAgain: true })) as never);
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockImplementation((async () => ({ status: 'denied', granted: false, canAskAgain: false })) as never);
    await render(<Qibla />);
    await waitFor(() => expect(track).toHaveBeenCalledTimes(2));
    expect(track.mock.calls).toEqual([
      ['Permission Prompt Shown', { permission: 'location', primed: false, source: 'qibla' }],
      ['Permission Result', { permission: 'location', granted: false, primed: false, prompted: true, source: 'qibla' }],
    ]);
    track.mockRestore();
  });

  it('does not open the sensor at all for an inactive instrument', async () => {
    await render(<Instrument bearing={0} active={false} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(jest.mocked(Location.watchHeadingAsync)).not.toHaveBeenCalled();
  });

  it.each(['permission', 'sensor'] as const)('ignores a late %s rejection after blur', async (stage) => {
    let rejectSetup!: (reason: Error) => void;
    if (stage === 'permission') {
      jest.mocked(Location.getForegroundPermissionsAsync).mockImplementationOnce(() =>
        new Promise((_resolve, reject) => { rejectSetup = reject; }));
    } else {
      jest.mocked(Location.watchHeadingAsync).mockImplementationOnce(() =>
        new Promise((_resolve, reject) => { rejectSetup = reject; }));
    }
    const view = await render(<Instrument bearing={0} />);
    await act(async () => {});
    expect(rejectSetup).toBeDefined();
    await view.rerender(<Instrument bearing={0} active={false} />);
    await act(async () => { rejectSetup(new Error('stale setup failed')); });
    expect(view.getByText('searching')).toBeTruthy();
    expect(view.queryByText('no compass')).toBeNull();
  });
});
