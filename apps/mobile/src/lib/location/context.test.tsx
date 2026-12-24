import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus, Pressable, Text } from 'react-native';

import { analytics } from '@/lib/analytics';
import { LocationProvider, useLocation, useLocationStatus } from './context';
import { storage } from '@/lib/storage';
import { SettingsProvider, useSettings } from '@/lib/settings/context';

const SETTINGS_KEY = 'prayerSettings:v1';

function Probe() {
  const { source, label } = useLocation();
  return <Text testID="location">{`${source}:${label}`}</Text>;
}

/** Surfaces the permission state as the app sees it, plus the one entry point that is
 *  allowed to raise the OS dialog — the explicit refresh Inställningar and the map's
 *  LocationHint both drive. */
function PermissionProbe() {
  const { source, permissionStatus } = useLocation();
  const { refresh } = useLocationStatus();
  return (
    <>
      <Text testID="location">{`${source}:${permissionStatus}`}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Uppdatera"
        onPress={() => void refresh('settings')}
      >
        <Text>Uppdatera</Text>
      </Pressable>
    </>
  );
}

async function mountPermissionProbe(): Promise<void> {
  await render(
    <SettingsProvider>
      <LocationProvider>
        <PermissionProbe />
      </LocationProvider>
    </SettingsProvider>,
  );
  await act(async () => {});
}

function permission(status: 'granted' | 'denied' | 'undetermined') {
  return {
    status,
    granted: status === 'granted',
    canAskAgain: status !== 'denied',
    expires: 'never',
  };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

describe('LocationProvider startup', () => {
  it('does not request GPS permission before persisted manual settings hydrate', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        locationMode: 'manual',
        manualLocation: { name: 'Göteborg', latitude: 57.7089, longitude: 11.9746 },
      }),
    );

    await render(
      <SettingsProvider>
        <LocationProvider>
          <Probe />
        </LocationProvider>
      </SettingsProvider>,
    );
    await act(async () => {});

    await waitFor(() => expect(screen.getByTestId('location').props.children).toBe('manual:Göteborg'));
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('continues to a fresh fix when the native preview fails', async () => {
    jest.mocked(Location.getLastKnownPositionAsync).mockRejectedValueOnce(new Error('Unavailable'));
    await renderHook(() => useLocation(), {
      wrapper: ({ children }) => <SettingsProvider><LocationProvider>{children}</LocationProvider></SettingsProvider>,
    });
    await waitFor(() => expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1));
    expect(Location.getLastKnownPositionAsync).toHaveBeenCalledWith({
      maxAge: 300_000,
      requiredAccuracy: 1_000,
    });
  });

  it('ignores malformed fresh native fixes instead of exposing or caching them', async () => {
    jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({
      coords: { latitude: Number.NaN, longitude: 18 },
    } as never);

    await render(
      <SettingsProvider>
        <LocationProvider>
          <Probe />
        </LocationProvider>
      </SettingsProvider>,
    );

    await waitFor(() => expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(screen.getByTestId('location').props.children).toBe('default:Stockholm (standard)');
    expect(await AsyncStorage.getItem('lastGpsCoords:v1')).toBeNull();
  });
});

// THE regression this block exists to prevent: the provider used to call
// requestForegroundPermissionsAsync() from its mount effect. On a first launch the OS
// location dialog therefore landed on top of the daybreak intro — a question about a
// screen the user had not yet seen a single prayer time on — and iOS spends that dialog
// exactly once. A reflexive "Don't allow" left the app permanently computing another
// city's times, with only an Inställningar footnote to admit it.
//
// The mount path must now READ the permission and never ask for it. Asking belongs to
// explicit gestures: Inställningar's "Uppdatera plats" row and the map's LocationHint.
describe('LocationProvider never prompts unprompted', () => {
  it('does not raise the OS dialog on mount while the permission is undetermined', async () => {
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(
      permission('undetermined') as never,
    );

    await mountPermissionProbe();

    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
    // 'undetermined', NOT 'denied'. `granted: false` covers both, and conflating them
    // would show a system-settings dead end to someone who was simply never asked.
    expect(screen.getByTestId('location').props.children).toBe('default:undetermined');
  });

  it('does not re-ask on mount after a refusal either', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue(permission('denied') as never);

    await mountPermissionProbe();

    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(screen.getByTestId('location').props.children).toBe('default:denied');
  });

  it('picks up a permission granted in system settings when the app returns', async () => {
    let onAppStateChange: ((state: AppStateStatus) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      onAppStateChange = listener;
      return { remove: jest.fn() };
    });
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValueOnce(permission('denied') as never)
      .mockResolvedValue(permission('granted') as never);

    await mountPermissionProbe();
    expect(screen.getByTestId('location').props.children).toBe('default:denied');

    await act(async () => onAppStateChange?.('active'));

    expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
    // Declining Google's location accuracy dialog foregrounds the app again.
    // A passive fix must never raise that dialog and restart the loop.
    expect(Location.getCurrentPositionAsync).toHaveBeenCalledWith(
      expect.objectContaining({ mayShowUserSettingsDialog: false }),
    );
    expect(screen.getByTestId('location').props.children).toBe('gps:granted');
  });

  // The other half of the contract: not prompting must not mean not working. A user who
  // granted the permission on an earlier launch gets their fix silently, as before.
  it('still fetches a fix on mount when the permission is already granted', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue(permission('granted') as never);

    await mountPermissionProbe();

    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('location').props.children).toBe('gps:granted');
  });

  it('keeps the Stockholm fallback when the permission read itself throws', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockRejectedValue(new Error('location services unavailable'));

    await mountPermissionProbe();

    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(screen.getByTestId('location').props.children).toBe('default:undetermined');
  });

  // Moving the prompt out of the effect must not have moved it out of the app.
  it('prompts when the user explicitly asks for a fix', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue(permission('undetermined') as never);
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValue(permission('granted') as never);

    await mountPermissionProbe();
    await act(async () => {
      await fireEvent.press(screen.getByLabelText('Uppdatera'));
    });

    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('location').props.children).toBe('gps:granted');
  });

  it('records a refusal from that explicit ask so Inställningar can offer its recovery link', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue(permission('undetermined') as never);
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValue(permission('denied') as never);

    await mountPermissionProbe();
    await act(async () => {
      await fireEvent.press(screen.getByLabelText('Uppdatera'));
    });

    expect(screen.getByTestId('location').props.children).toBe('default:denied');
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  // Permission Prompt Shown has to mean the dialog was on screen. The request is made either
  // way (it is how an answered permission is read back), but a permission the OS will not
  // ask about again shows nothing, and must not be counted as a prompt.
  it('reports the dialog only when the OS will show it, and the answer every time', async () => {
    const track = jest.spyOn(analytics, 'track').mockResolvedValue(undefined);
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue(permission('undetermined') as never);
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValue(permission('denied') as never);
    await mountPermissionProbe();
    await act(async () => {
      await fireEvent.press(screen.getByLabelText('Uppdatera'));
    });
    // Refused for good: the second tap reaches the OS, which answers without a dialog.
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('denied') as never);
    await act(async () => {
      await fireEvent.press(screen.getByLabelText('Uppdatera'));
    });

    expect(track.mock.calls).toEqual([
      ['Permission Prompt Shown', { permission: 'location', primed: false, source: 'settings' }],
      ['Permission Result', { permission: 'location', granted: false, primed: false, prompted: true, source: 'settings' }],
      ['Permission Result', { permission: 'location', granted: false, primed: false, prompted: false, source: 'settings' }],
    ]);
    track.mockRestore();
  });
});

it('times out stalled GPS, permits retry, and ignores a late obsolete fix', async () => {
  jest.useFakeTimers();
  try {
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('granted') as never);
    jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue(permission('granted') as never);
    jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValue(null);
    let lateFix: ((fix: Location.LocationObject) => void) | undefined;
    jest.mocked(Location.getCurrentPositionAsync).mockImplementationOnce(
      () => new Promise((resolve) => { lateFix = resolve; }),
    ).mockResolvedValue({ coords: { latitude: 57.7089, longitude: 11.9746 } } as never);
    const { result } = await renderHook(() => ({ ...useLocation(), ...useLocationStatus() }), {
      wrapper: ({ children }) => <SettingsProvider><LocationProvider>{children}</LocationProvider></SettingsProvider>,
    });
    await act(async () => {});
    expect(result.current.locating).toBe(true);
    await act(async () => { await jest.advanceTimersByTimeAsync(20_000); });
    expect(result.current.locating).toBe(false);
    await act(async () => { expect(await result.current.refresh('settings')).toBe('ok'); });
    const freshCoords = result.current.coords;
    await act(() => lateFix?.({ coords: { latitude: 55.605, longitude: 13.0038 } } as never));
    expect(result.current.coords).toEqual(freshCoords);
    expect(JSON.parse((await AsyncStorage.getItem('lastGpsCoords:v1'))!).latitude).toBe(57.7089);
  } finally {
    jest.useRealTimers();
  }
});

it('recovers when the last-known lookup stalls without starting its stale current lookup', async () => {
  jest.useFakeTimers();
  try {
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('granted') as never);
    let finishLast: ((fix: null) => void) | undefined;
    jest.mocked(Location.getLastKnownPositionAsync).mockImplementationOnce(
      () => new Promise((resolve) => { finishLast = resolve; }),
    );
    const { result } = await renderHook(() => useLocationStatus(), {
      wrapper: ({ children }) => <SettingsProvider><LocationProvider>{children}</LocationProvider></SettingsProvider>,
    });
    await act(async () => {});
    await act(async () => { await jest.advanceTimersByTimeAsync(20_000); });
    expect(result.current.locating).toBe(false);
    await act(() => finishLast?.(null));
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

describe('GPS freshness', () => {
  const stockholm = { latitude: 59.3293, longitude: 18.0686 };
  const gothenburg = { latitude: 57.7089, longitude: 11.9746 };
  const halfHour = 30 * 60_000;

  async function mountLocation() {
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('granted') as never);
    const hook = await renderHook(() => useLocation(), {
      wrapper: ({ children }) => <SettingsProvider><LocationProvider>{children}</LocationProvider></SettingsProvider>,
    });
    await act(async () => {});
    return hook.result;
  }

  it('keeps disk coordinates marked as cached when the current request returns an old position', async () => {
    await AsyncStorage.setItem('lastGpsCoords:v1', JSON.stringify(gothenburg));
    jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({
      coords: stockholm, timestamp: Date.now() - halfHour,
    } as never);
    const result = await mountLocation();
    expect(result.current).toMatchObject({ coords: gothenburg, locationIsCached: true });
    expect(JSON.parse((await AsyncStorage.getItem('lastGpsCoords:v1'))!)).toEqual(gothenburg);
  });

  it('rechecks permission on quick resumes but waits for a new fix until two minutes', async () => {
    jest.useFakeTimers();
    const listeners = jest.spyOn(AppState, 'addEventListener');
    try {
      jest.mocked(Location.getCurrentPositionAsync)
        .mockResolvedValueOnce({ coords: stockholm } as never)
        .mockResolvedValueOnce({ coords: gothenburg } as never);
      const result = await mountLocation();
      const change = listeners.mock.calls.at(-1)?.[1];
      expect(change).toBeDefined();
      await act(async () => change?.('active'));
      expect(Location.getForegroundPermissionsAsync).toHaveBeenCalledTimes(2);
      expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
      await act(async () => { await jest.advanceTimersByTimeAsync(120_000); });
      await act(async () => change?.('active'));
      expect(result.current.coords).toEqual(gothenburg);
      jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValueOnce(permission('denied') as never);
      await act(async () => change?.('active'));
      expect(result.current.locationIsCached).toBe(true);
      expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('uses the cached city for a background launch and requests GPS on foreground', async () => {
    const original = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    try {
      Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'background' });
      await AsyncStorage.setItem('lastGpsCoords:v1', JSON.stringify(gothenburg));
      jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({ coords: stockholm } as never);
      const result = await mountLocation();
      expect(result.current.coords).toEqual(gothenburg);
      expect(Location.getLastKnownPositionAsync).not.toHaveBeenCalled();
      expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
      const change = jest.mocked(AppState).addEventListener.mock.calls.at(-1)?.[1];
      Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
      await act(async () => change?.('active'));
      expect(result.current.coords).toEqual(stockholm);
      expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(AppState, 'currentState', original);
    }
  });

  it('leaves the schedules alone in the background when the saved position is damaged', async () => {
    const original = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    try {
      Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'background' });
      await AsyncStorage.setItem('lastGpsCoords:v1', '{');
      const listeners = jest.spyOn(AppState, 'addEventListener');
      const result = await mountLocation();
      // Not ready: nothing may be scheduled for the default place while nobody can see it.
      expect(result.current.locationReady).toBe(false);
      Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
      await act(async () => { for (const [, change] of [...listeners.mock.calls]) change('active'); });
      expect(result.current.locationReady).toBe(true);
    } finally {
      Object.defineProperty(AppState, 'currentState', original);
    }
  });

  it('waits for foreground before starting a passive fix after a slow cache lookup', async () => {
    const original = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    const state = (value: AppStateStatus) => Object.defineProperty(AppState, 'currentState', { configurable: true, value });
    const listeners = jest.spyOn(AppState, 'addEventListener');
    try {
      state('active');
      let finish!: (value: null) => void;
      jest.mocked(Location.getLastKnownPositionAsync).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({ coords: stockholm } as never);
      const result = await mountLocation();
      const change = listeners.mock.calls.at(-1)?.[1];
      state('background');
      await act(async () => { change?.('background'); finish(null); });
      expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
      state('active');
      await act(async () => change?.('active'));
      expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
      expect(result.current.coords).toEqual(stockholm);
    } finally {
      Object.defineProperty(AppState, 'currentState', original);
    }
  });

  it('refreshes after travel, marks a failed fix and avoids background lookups', async () => {
    const original = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    jest.useFakeTimers();
    try {
      jest.mocked(Location.getCurrentPositionAsync)
        .mockResolvedValueOnce({ coords: stockholm } as never)
        .mockResolvedValueOnce({ coords: gothenburg } as never)
        .mockRejectedValueOnce(new Error('Offline'));
      const result = await mountLocation();
      expect(result.current).toMatchObject({ coords: stockholm, locationIsCached: false });
      await act(async () => { await jest.advanceTimersByTimeAsync(halfHour); });
      expect(result.current).toMatchObject({ coords: gothenburg, locationIsCached: false });
      await act(async () => { await jest.advanceTimersByTimeAsync(halfHour); });
      expect(result.current).toMatchObject({ coords: gothenburg, locationIsCached: true });
      Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'background' });
      await act(async () => { await jest.advanceTimersByTimeAsync(halfHour); });
      expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(3);
      expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
      Object.defineProperty(AppState, 'currentState', original);
    }
  });
});

it('waits for saved preferences before using automatic GPS when settings storage fails', async () => {
  const read = storage.getItem;
  const get = jest.spyOn(storage, 'getItem').mockImplementation(key =>
    key === SETTINGS_KEY ? Promise.reject(new Error('locked')) : read(key));
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('granted') as never);
    const { result } = await renderHook(() => useSettings(), {
      wrapper: ({ children }) => <SettingsProvider><LocationProvider>{children}</LocationProvider></SettingsProvider>,
    });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.settingsReady).toBe(false);
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  } finally {
    get.mockRestore();
    warn.mockRestore();
  }
});

it('discards a late automatic GPS result after choosing a city and resumes when GPS is reselected', async () => {
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(permission('granted') as never);
  jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValue(null);
  const old = { latitude: 55.605, longitude: 13.0038 };
  const current = { latitude: 59.3293, longitude: 18.0686 };
  let finish!: (fix: Location.LocationObject) => void;
  jest.mocked(Location.getCurrentPositionAsync)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ coords: current } as never);
  const { result } = await renderHook(() => ({ ...useLocation(), ...useSettings() }), {
    wrapper: ({ children }) => <SettingsProvider><LocationProvider>{children}</LocationProvider></SettingsProvider>,
  });
  await waitFor(() => expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1));
  await act(() => result.current.update({ locationMode: 'manual' }));
  await act(() => result.current.update({ locationMode: 'gps' }));
  const save = jest.spyOn(storage, 'setItem');
  try {
    await act(() => finish({ coords: old } as never));
    await waitFor(() => expect(result.current.coords).toEqual(current));
    expect(save).not.toHaveBeenCalledWith('lastGpsCoords:v1', JSON.stringify(old));
    expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
  } finally {
    save.mockRestore();
  }
});

it('waits for the saved location before letting a default coordinate reach native schedules', async () => {
  const fix = { latitude: 57.7, longitude: 11.97 };
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const read = storage.getItem.bind(storage);
  const mock = jest.spyOn(storage, 'getItem').mockImplementation(async key => {
    if (key !== 'lastGpsCoords:v1') return read(key);
    await gate;
    return JSON.stringify(fix);
  });
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue({ granted: false, status: 'denied' } as never);
  try {
    const { result } = await renderHook(() => ({ ...useLocation(), ...useSettings() }), {
      wrapper: ({ children }) => <SettingsProvider><LocationProvider>{children}</LocationProvider></SettingsProvider>,
    });
    await waitFor(() => expect(result.current.settingsReady).toBe(true));
    expect(result.current.source).toBe('default');
    expect(result.current.locationReady).toBe(false);
    await act(async () => { release(); });
    expect(result.current).toMatchObject({ locationReady: true, coords: fix });
  } finally {
    release();
    mock.mockRestore();
  }
});
