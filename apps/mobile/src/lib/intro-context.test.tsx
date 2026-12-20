// The context layer intro.test.ts doesn't reach: the startup deadline, replay(), and how
// complete() records the outcome of a pass — plus the no-provider default a screen mounted
// alone (most of bonetider.tsx's own tests) falls back to. guided-setup.test.tsx drives the
// first run itself on the real map screen.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';

import * as intro from './intro';
import { IntroProvider, useIntro, useOptionalIntroReplay } from './intro-context';

describe('IntroProvider', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it('opens the map when the introduction read stalls and ignores a late first-run result', async () => {
    jest.useFakeTimers();
    let finishRead!: (value: Awaited<ReturnType<typeof intro.loadIntro>>) => void;
    const read = jest.spyOn(intro, 'loadIntro').mockImplementationOnce(() =>
      new Promise((resolve) => { finishRead = resolve; }),
    );
    try {
      const { result } = await renderHook(() => useIntro(), { wrapper: IntroProvider });
      expect(result.current.status).toBe('unknown');
      await act(() => { jest.advanceTimersByTime(2000); });
      expect(result.current.status).toBe('done');
      await act(async () => { finishRead({ status: 'pending', history: null }); });
      expect(result.current.status).toBe('done');
      expect(await AsyncStorage.getItem('introSeen:v1')).toBeNull();
    } finally {
      read.mockRestore();
      jest.useRealTimers();
    }
  });

  it('keeps an explicit replay and its outcome when startup storage answers late', async () => {
    let finishRead!: (value: Awaited<ReturnType<typeof intro.loadIntro>>) => void;
    const read = jest.spyOn(intro, 'loadIntro').mockImplementationOnce(() =>
      new Promise((resolve) => { finishRead = resolve; }),
    );
    try {
      const { result } = await renderHook(() => useIntro(), { wrapper: IntroProvider });
      await act(() => result.current.replay());
      await act(() => result.current.complete('skipped'));
      await act(async () => { finishRead({ status: 'pending', history: null }); });
      expect(result.current.status).toBe('done');
      expect(result.current.history).toBe('skipped');
    } finally {
      read.mockRestore();
    }
  });

  it.each([false, true])('preserves the original outcome when the startup read arrives after timeout (replay=%s)', async (replay) => {
    // The routing deadline also discarded stored history. Skipping a replay then
    // overwrote a returning reader's completed first pass on disk.
    jest.useFakeTimers();
    let finishRead!: (value: Awaited<ReturnType<typeof intro.loadIntro>>) => void;
    const read = jest.spyOn(intro, 'loadIntro').mockImplementationOnce(() =>
      new Promise((resolve) => { finishRead = resolve; }),
    );
    try {
      await AsyncStorage.setItem('introSeen:v1', JSON.stringify({ completed: true, outcome: 'completed' }));
      const { result } = await renderHook(() => useIntro(), { wrapper: IntroProvider });
      await act(() => { jest.advanceTimersByTime(2000); });
      if (replay) {
        await act(() => result.current.replay());
        await act(() => result.current.complete('skipped'));
      }
      await act(async () => { finishRead({ status: 'done', history: 'completed' }); });
      expect(result.current.status).toBe('done');
      expect(result.current.history).toBe('completed');
      expect(JSON.parse((await AsyncStorage.getItem('introSeen:v1'))!).outcome).toBe('completed');
    } finally {
      read.mockRestore();
      jest.useRealTimers();
    }
  });

  it('complete() opens the map at once, before the record is on disk', async () => {
    const { result } = await renderHook(() => useIntro(), { wrapper: IntroProvider });
    await act(async () => {});
    expect(result.current.status).toBe('pending');

    await act(() => {
      result.current.complete();
    });

    expect(result.current.status).toBe('done');
    expect(result.current.history).toBe('completed');
  });

  it('marks a replay as such until it completes, and keeps the first pass\'s outcome through it', async () => {
    // intro_status says how the install BEGAN. A reader who finished the introduction and
    // later re-reads it, leaving through "Hoppa över", has not become someone who skipped it.
    const { result } = await renderHook(() => useIntro(), { wrapper: IntroProvider });
    await act(async () => {});
    expect(result.current.history).toBeNull();
    expect(result.current.replaying).toBe(false);

    await act(() => {
      result.current.complete('completed');
    });
    expect(result.current.history).toBe('completed');

    await act(() => {
      result.current.replay();
    });
    expect(result.current.replaying).toBe(true);
    await act(async () => {
      result.current.complete('skipped');
    });
    expect(result.current.replaying).toBe(false);
    expect(result.current.history).toBe('completed');
    expect(JSON.parse((await AsyncStorage.getItem('introSeen:v1')) as string)).toMatchObject({
      outcome: 'completed',
    });
  });

  it('gives an install that predates the introduction the outcome of its first pass', async () => {
    await AsyncStorage.setItem('prayerSettings:v1', JSON.stringify({ calculationMethod: 'Turkey' }));
    const { result } = await renderHook(() => useIntro(), { wrapper: IntroProvider });
    await act(async () => {});
    expect(result.current.history).toBe('not_shown');

    await act(() => {
      result.current.replay();
    });
    await act(() => {
      result.current.complete('skipped');
    });
    expect(result.current.history).toBe('skipped');
  });

  it('is never replaying with no provider — the fallback bonetider.tsx\'s own tests rely on', async () => {
    const { result } = await renderHook(() => useOptionalIntroReplay());
    expect(result.current.replaying).toBe(false);
  });

  it('reports a replay to a screen that asks without requiring the provider', async () => {
    const { result } = await renderHook(() => ({ intro: useIntro(), optional: useOptionalIntroReplay() }), { wrapper: IntroProvider });
    await act(async () => {});
    expect(result.current.optional.replaying).toBe(false);
    await act(() => result.current.intro.replay());
    expect(result.current.optional.replaying).toBe(true);
    await act(() => result.current.intro.complete());
    expect(result.current.optional.replaying).toBe(false);
  });
});
