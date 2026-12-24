
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { oracleTimes } from '@/test-utils/prayer-oracle';
import { syncAndroidPrayerNotification } from './android-ongoing';

const mockCountdown = {
  show: jest.fn(async (..._args: unknown[]) => {}),
  clear: jest.fn(async () => {}),
};
jest.mock('expo', () => ({
  ...jest.requireActual<object>('expo'),
  // Looked up on each call: the module under test asks for it before the constant above exists.
  requireOptionalNativeModule: (name: string) => name === 'PrayerCountdown' ? {
    show: (...args: unknown[]) => mockCountdown.show(...args), clear: () => mockCountdown.clear(),
  } : null,
}));

const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };
const times = oracleTimes(STOCKHOLM, new Date(2026, 9, 17));
const MINUTE = 60_000;
const beforeIsha = times.isha.getTime() - 30 * MINUTE;
const reminders = (notifications: Partial<PrayerSettings['notifications']> = {}): PrayerSettings => ({
  ...DEFAULT_SETTINGS, notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true, ...notifications },
});
const clock = (date: Date) => date.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
const shown = (call = 0) => {
  const [prayer, channel, title, text, atMs, url] = mockCountdown.show.mock.calls[call]!;
  return { prayer, channel, title, text, atMs, url };
};

beforeEach(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  mockCountdown.show.mockClear();
  mockCountdown.clear.mockClear();
});

describe('the ongoing countdown on Android', () => {
  it('names the prayer, its time and what follows, and hands the clock to the system', async () => {
    await syncAndroidPrayerNotification(STOCKHOLM, reminders(), beforeIsha);
    expect(shown()).toMatchObject({
      channel: 'prayer-upcoming-v1',
      title: `ʿIshāʾ ${clock(times.isha)}`,
      text: expect.stringMatching(/^Därefter Fajr \d\d:\d\d$/),
      atMs: times.isha.getTime(),
      url: 'islamse:///countdown/prayer-times',
    });
  });

  it('is a quiet channel in the same group as the reminders', () => {
    // Created once a session, by the first sync above.
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith('prayer-upcoming-v1', expect.objectContaining({
      name: 'Nästa bön', groupId: 'prayers', importance: Notifications.AndroidImportance.LOW, sound: null,
    }));
    // Android refuses a channel whose group does not exist yet, and this may run before the reminders.
    const [group] = jest.mocked(Notifications.setNotificationChannelGroupAsync).mock.invocationCallOrder;
    const [channel] = jest.mocked(Notifications.setNotificationChannelAsync).mock.invocationCallOrder;
    expect(group).toBeLessThan(channel!);
  });

  it('counts to the end of Fajr for a reader who wants to be reminded of it', async () => {
    const beforeSunrise = times.sunrise.getTime() - 30 * MINUTE;
    await syncAndroidPrayerNotification(STOCKHOLM, reminders({ fajrWindowEnd: true }), beforeSunrise);
    expect(shown().title).toBe(`Fajr slutar ${clock(times.sunrise)}`);
  });

  // The module remembers the prayer that was swiped away (CountdownDismissedReceiver) and stays
  // silent when asked to show it again, also in a new process. That holds only if every sync
  // gives the prayer the same name, and the next one another.
  it('gives a prayer one name for as long as it is counted down to', async () => {
    await syncAndroidPrayerNotification(STOCKHOLM, reminders(), beforeIsha);
    await syncAndroidPrayerNotification(STOCKHOLM, reminders(), beforeIsha + 20 * MINUTE);
    // Another position: Uppsala, where ʿIshāʾ falls at another minute.
    await syncAndroidPrayerNotification({ latitude: 59.8586, longitude: 17.6389 }, reminders(), beforeIsha);
    const nextDay = oracleTimes(STOCKHOLM, new Date(2026, 9, 18)).isha.getTime();
    await syncAndroidPrayerNotification(STOCKHOLM, reminders(), nextDay - 30 * MINUTE);
    await syncAndroidPrayerNotification(STOCKHOLM, reminders(), times.maghrib.getTime() - 30 * MINUTE);
    const [first, again, uppsala, tomorrow, maghrib] = [0, 1, 2, 3, 4].map(call => shown(call));
    expect(again!.prayer).toBe(first!.prayer);
    expect(uppsala!.atMs).not.toBe(first!.atMs);
    expect(uppsala!.prayer).toBe(first!.prayer);
    expect(new Set([first, tomorrow, maghrib].map(call => call!.prayer)).size).toBe(3);
  });

  it.each([
    ['reminders are off', reminders({ enabled: false }), beforeIsha],
    ['this prayer has no reminder', reminders({ prayers: { ...DEFAULT_SETTINGS.notifications.prayers, isha: false } }), beforeIsha],
    ['the prayer is more than an hour away', reminders(), times.isha.getTime() - 61 * MINUTE],
  ])('is taken down when %s', async (_why, settings, now) => {
    await syncAndroidPrayerNotification(STOCKHOLM, settings, now);
    expect(mockCountdown.clear).toHaveBeenCalledTimes(1);
    expect(mockCountdown.show).not.toHaveBeenCalled();
  });

  it('lets a newer sync overrule one still waiting for the permission', async () => {
    const older = syncAndroidPrayerNotification(STOCKHOLM, reminders(), beforeIsha);
    await syncAndroidPrayerNotification(STOCKHOLM, reminders({ enabled: false }), beforeIsha);
    await older;
    expect(mockCountdown.show).not.toHaveBeenCalled();
    expect(mockCountdown.clear).toHaveBeenCalledTimes(1);
  });

  it('never fails the caller, and tries again at the next sync', async () => {
    mockCountdown.show.mockRejectedValueOnce(new Error('temporarily unavailable'));
    await expect(syncAndroidPrayerNotification(STOCKHOLM, reminders(), beforeIsha)).resolves.toBeUndefined();
    await syncAndroidPrayerNotification(STOCKHOLM, reminders(), beforeIsha);
    expect(mockCountdown.show).toHaveBeenCalledTimes(2);
  });

  it('is left to the Live Activity on iOS', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    await syncAndroidPrayerNotification(STOCKHOLM, reminders(), beforeIsha);
    expect(mockCountdown.show).not.toHaveBeenCalled();
    expect(mockCountdown.clear).not.toHaveBeenCalled();
  });
});
