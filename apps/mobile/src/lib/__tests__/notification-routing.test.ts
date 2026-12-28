import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { AppState, type AppStateStatus } from 'react-native';

import { analytics } from '@/lib/analytics';
import {
  notificationAction,
  notificationPrayer,
  routeToMap,
  subscribeNotificationRouting,
} from '@/lib/notification-routing';
import { first } from '@/test-utils/at';

const listenerMock =
  Notifications.addNotificationResponseReceivedListener as unknown as jest.MockedFunction<
    typeof Notifications.addNotificationResponseReceivedListener
  >;
const dismissToMock = router.dismissTo as unknown as jest.MockedFunction<typeof router.dismissTo>;
/** The map, told to leave any preview; and Qibla, which the map opens itself. */
const TIMES = { pathname: '/bonetider', params: { shortcut: 'times' } } as const;
const QIBLA = { pathname: '/bonetider', params: { shortcut: 'qibla' } } as const;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('notification routing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    listenerMock.mockImplementation(() => ({ remove: jest.fn() }));
  });

  it('sends a tapped alert to Bönetider', () => {
    // A cold start gets there by way of the "/" redirect, but a warm app used to just
    // foreground whichever sheet was open, so tapping a prayer reminder could land you in
    // Inställningar. What this does to the stack is in notification-routing.router.test.tsx.
    subscribeNotificationRouting();
    const handler = first(first(listenerMock.mock.calls, 'listener calls'), 'listener arg');
    handler({} as never);
    expect(dismissToMock).toHaveBeenCalledWith(TIMES);
  });

  it('survives a response that arrives before the navigator is ready', () => {
    // expo-notifications can deliver a response during startup; a throw here would take
    // down the root layout for a notification the user did nothing wrong to send.
    dismissToMock.mockImplementationOnce(() => {
      throw new Error('navigation not ready');
    });
    expect(() => routeToMap('times')).not.toThrow();
  });

  it('unsubscribes the listener it registered', () => {
    const remove = jest.fn();
    listenerMock.mockImplementation(() => ({ remove }));
    subscribeNotificationRouting()();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

/** A tap on a scheduled prayer alert, shaped as expo-notifications delivers it. */
function tap(id: string, key: unknown, actionIdentifier = Notifications.DEFAULT_ACTION_IDENTIFIER) {
  return {
    actionIdentifier,
    notification: { request: { identifier: id, content: { data: { key, silent: false, source: 'prayer-times' } } } },
  } as unknown as Notifications.NotificationResponse;
}

/** analytics.track, recorded: what each test reads back is exactly what was sent. */
const spyOnTrack = () => jest.spyOn(analytics, 'track').mockResolvedValue(undefined);

describe('Notification Opened', () => {
  const lastResponseMock = jest.mocked(Notifications.getLastNotificationResponse);
  let track: ReturnType<typeof spyOnTrack>;

  beforeEach(() => {
    jest.clearAllMocks();
    listenerMock.mockImplementation(() => ({ remove: jest.fn() }));
    track = spyOnTrack();
  });
  afterEach(() => {
    track.mockRestore();
    lastResponseMock.mockReturnValue(null);
  });

  it('reports the tap that started the app as cold, once, however many times it is delivered', () => {
    // A cold tap is waiting as the last response when the root mounts, and expo can hand
    // the same response to the listener as well. Two events for one tap would double the
    // number this event exists to measure: whether reminders bring readers back.
    lastResponseMock.mockReturnValue(tap('cold-1', 'fajr'));
    subscribeNotificationRouting();
    const handler = first(first(listenerMock.mock.calls, 'listener calls'), 'listener arg');
    handler(tap('cold-1', 'fajr'));
    expect(track.mock.calls).toEqual([
      ['Notification Opened', { prayer: 'fajr', action: 'tap', cold: true }],
    ]);
    // Routing is not analytics' to skip: the duplicate still lands on the prayer times.
    expect(dismissToMock).toHaveBeenCalledWith(TIMES);
  });

  it('still routes a response with nothing in it, and reports nothing for it', () => {
    subscribeNotificationRouting();
    const handler = first(first(listenerMock.mock.calls, 'listener calls'), 'listener arg');
    handler({} as never);
    expect(dismissToMock).toHaveBeenCalledWith(TIMES);
    expect(track).not.toHaveBeenCalled();
  });

  it('opens Qibla from the button on a warm app, and the times from the button older alerts carry', () => {
    subscribeNotificationRouting();
    const handler = first(first(listenerMock.mock.calls, 'listener calls'), 'listener arg');
    handler(tap('warm-qibla', 'asr', 'open-qibla'));
    expect(dismissToMock).toHaveBeenLastCalledWith(QIBLA);
    handler(tap('warm-old', 'asr', 'open-prayer-times'));
    expect(dismissToMock).toHaveBeenLastCalledWith(TIMES);
    expect(track.mock.calls).toMatchObject([
      ['Notification Opened', { prayer: 'asr', action: 'qibla' }],
      ['Notification Opened', { prayer: 'asr', action: 'button' }],
    ]);
  });

  it('hands a cold Qibla tap to the launch gate once, also when the root mounts again', async () => {
    lastResponseMock.mockReturnValue(tap('cold-qibla', 'asr', 'open-qibla'));
    subscribeNotificationRouting()();
    await settle();
    expect(jest.mocked(router.setParams).mock.calls).toEqual([[{ shortcut: 'qibla' }]]);
    expect(dismissToMock).not.toHaveBeenCalled();
    subscribeNotificationRouting();
    await settle();
    expect(router.setParams).toHaveBeenCalledTimes(1);
  });

  it('leaves a cold tap on the alert or the older button to the launch redirect', async () => {
    for (const [id, action] of [['cold-tap', undefined], ['cold-old', 'open-prayer-times']] as const) {
      lastResponseMock.mockReturnValue(tap(id, 'asr', action));
      subscribeNotificationRouting();
    }
    await settle();
    expect(router.setParams).not.toHaveBeenCalled();
    expect(dismissToMock).not.toHaveBeenCalled();
  });

  it('names the alert by its slot and the button by what it is, never by anything else', () => {
    expect(notificationPrayer({ key: 'isha' })).toBe('isha');
    expect(notificationPrayer({ key: 'sunrise' })).toBe('sunrise');
    expect(notificationPrayer({ key: 'lastThird' })).toBe('lastThird');
    // Whatever else an alert might carry is not echoed into Mixpanel.
    expect(notificationPrayer({ key: 'Göteborg 59.3,18.0' })).toBe('other');
    expect(notificationPrayer(undefined)).toBe('other');
    expect(notificationAction(Notifications.DEFAULT_ACTION_IDENTIFIER)).toBe('tap');
    expect(notificationAction('open-prayer-times')).toBe('button');
    expect(notificationAction('open-qibla')).toBe('qibla');
    expect(notificationAction(undefined)).toBe('other');
  });
});

describe('delivered alerts', () => {
  const original = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
  // Not in the shared mock, where a missing method fails quietly like an unsupported platform.
  const tray: { getPresentedNotificationsAsync?: unknown; dismissNotificationAsync?: unknown } = Notifications;
  const dismiss = jest.fn(async (_id: string) => undefined);
  let onChange: ((state: AppStateStatus) => void) | undefined;
  const delivered = (id: string, key: string, at: number, source = 'prayer-times') =>
    ({ request: { identifier: id, content: { data: { key, prayerAt: at, source } } } });

  beforeEach(() => {
    jest.clearAllMocks();
    listenerMock.mockImplementation(() => ({ remove: jest.fn() }));
    tray.dismissNotificationAsync = dismiss;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, handler) => {
      onChange = handler;
      return { remove: jest.fn() };
    });
  });
  afterEach(() => {
    Object.defineProperty(AppState, 'currentState', original);
    jest.restoreAllMocks();
    delete tray.dismissNotificationAsync;
    delete tray.getPresentedNotificationsAsync;
  });

  const HOUR = 3_600_000;
  const show = (list: ReturnType<typeof delivered>[]) => { tray.getPresentedNotificationsAsync = async () => list; };

  // Yesterday's five prayers lay beside today's.
  it('takes down the ones a later prayer has replaced when the app is opened, and only those', async () => {
    const now = Date.now();
    show([
      delivered('yesterday', 'isha', now - 14 * HOUR),
      delivered('fajr', 'fajr', now - 6 * HOUR),
      delivered('dhuhr', 'dhuhr', now - HOUR),
      delivered('asr-soon', 'asr', now + HOUR / 6),
      delivered('other', 'fajr', now - 20 * HOUR, 'something-else'),
    ]);
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'background' });
    subscribeNotificationRouting();
    await settle();
    expect(dismiss).not.toHaveBeenCalled();
    onChange?.('active');
    await settle();
    expect(dismiss.mock.calls.map(([id]) => id).sort()).toEqual(['fajr', 'yesterday']);
  });

  it('keeps ʿIshāʾ when the last third of the night begins', async () => {
    const now = Date.now();
    show([delivered('maghrib', 'maghrib', now - 9 * HOUR), delivered('isha', 'isha', now - 7 * HOUR), delivered('night', 'lastThird', now - HOUR)]);
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
    subscribeNotificationRouting();
    await settle();
    expect(dismiss.mock.calls).toEqual([['maghrib']]);
  });
});
