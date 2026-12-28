import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { lastScheduledReminder, readPrayerEvidence, readReminderAuthorization, reminderChannelBlocked, verifyPrayerSchedule, syncPrayerNotifications, resetSyncStateForTests } from './notifications';
import { DEFAULT_SETTINGS } from './settings/types';
import { reminderSelection } from './first-run';
import { namedPlace, getPlaces, placeTitle } from './places/nearest';
import { getDisplayZone } from './zone-time';
import * as alarms from './fajr-alarm';
import { NOTIFICATION_TEXT_VERSION } from './alert-copy';
import { formatTime } from './prayer-times';

const places = getPlaces().filter(p => p.name === 'Berg');
const coords = namedPlace(places.find(p => p.county === 'Västernorrland')!);
const settings = { ...DEFAULT_SETTINGS, locationMode: 'manual' as const, manualLocation: coords, notifications: reminderSelection(DEFAULT_SETTINGS.notifications, DEFAULT_SETTINGS.notifications.prayers) };
type Request = Notifications.NotificationRequest;
type Input = Parameters<typeof Notifications.scheduleNotificationAsync>[0];
let pending: Request[];
let snapshot: (requests: Request[]) => Request[];
const full = { granted: true, canAskAgain: true, status: 'granted', expires: 'never', ios: { status: 2 } } as Notifications.NotificationPermissionsStatus;

beforeEach(() => {
  resetSyncStateForTests();
  pending = [];
  snapshot = r => r;
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation(async id => { pending = pending.filter(r => r.identifier !== id); });
  jest.mocked(Notifications.getNotificationChannelAsync).mockResolvedValue({ importance: Notifications.AndroidImportance.DEFAULT } as Notifications.NotificationChannel);
  jest.mocked(Notifications.getNotificationChannelGroupAsync).mockResolvedValue({ isBlocked: false } as Notifications.NotificationChannelGroup);
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-23T09:41:00+01:00'));
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(full);
  jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockImplementation(async () => snapshot(pending));
  jest.mocked(Notifications.scheduleNotificationAsync).mockImplementation(async (r: Input) => {
    const t = r.trigger as Notifications.CalendarTriggerInput & { date?: Date };
    const trigger = Platform.OS === 'ios'
      ? { type: 'calendar', repeats: false, dateComponents: { ...t, timeZone: t.timezone } }
      : { type: 'date', value: t.date!.getTime(), channelId: (r.trigger as Notifications.DateTriggerInput).channelId };
    const identifier = r.identifier!;
    pending = pending.filter(item => item.identifier !== identifier);
    pending.push({ identifier, trigger, content: r.content } as Request);
    return identifier;
  });
});
afterEach(() => { jest.restoreAllMocks(); });

it.each(['ios', 'android'] as const)('confirms the real OS date for the selected Berg on %s', async os => {
  const old = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
  try {
    expect(placeTitle(coords)).toBe('Berg, Västernorrland');
    const { alerts } = await verifyPrayerSchedule(coords, settings);
    expect(alerts[0]?.key).toBe('dhuhr');
    expect(formatTime(alerts[0]?.fireAt)).toBe('11:38');
    expect(alerts.find(a => a.key === 'fajr')?.fireAt.getTime()).toBeGreaterThan(Date.parse('2026-11-24T00:00:00+01:00'));
  } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: old }); }
});

// The old confirmation inferred bells from enabled switches even with an empty pending queue.
it.each(['empty', 'wrong time', 'wrong ID', 'wrong place', 'stale prayer', 'revoked', 'provisional'] as const)('withholds confirmation for %s', async reason => {
  snapshot = items => {
    if (reason === 'empty') return [];
    return items.map(r => {
      if (reason === 'wrong ID') return { ...r, identifier: 'superseded-' + r.identifier };
      if (reason === 'wrong time') return { ...r, trigger: null };
      if (reason === 'wrong place' || reason === 'stale prayer') return { ...r, content: {
        ...r.content, data: { ...r.content.data, ...(reason === 'wrong place' ? { context: 'other' } : { prayerAt: 0 }) },
      } };
      return r;
    });
  };
  if (reason === 'revoked' || reason === 'provisional') {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce(full).mockResolvedValue({
      ...full, granted: reason === 'provisional', ios: { ...full.ios!, status: reason === 'provisional' ? 3 : 1 },
    });
  }
  expect((await verifyPrayerSchedule(coords, settings)).alerts).toEqual([]);
});

// A successful older reconcile used to confirm reminders after a newer choice had turned them off.
it('rejects a superseded generation and verifies only the native requests actually present', async () => {
  snapshot = items => items.filter(r => r.content.data?.key === 'asr');
  const stale = verifyPrayerSchedule(coords, settings);
  const off = verifyPrayerSchedule(coords, { ...settings, notifications: DEFAULT_SETTINGS.notifications });
  expect((await stale).alerts).toEqual([]);
  expect((await off).pending).toBe('none');
  const result = await verifyPrayerSchedule(coords, settings);
  expect(result.pending).toBe('some');
  expect([...new Set(result.alerts.map(a => a.key))]).toEqual(['asr']);
});

it('keeps native read errors separate from an observed empty queue', async () => {
  jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockRejectedValue(new Error('unavailable'));
  expect(await verifyPrayerSchedule(coords, settings)).toMatchObject({ auth: 'full', pending: 'unknown', alerts: [] });
});

// Expo writes its Android request record before AlarmManager accepts it.
it('never certifies failed Android registrations, cleans their records and retries them', async () => {
  const malmo = namedPlace(getPlaces().find(p => p.name === 'Malmö')!);
  const prefs = { ...settings, manualLocation: malmo };
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  try {
    let failure: 'all' | 'partial' | 'none' = 'all';
    jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation(async id => { pending = pending.filter(r => r.identifier !== id); });
    const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
    schedule.mockImplementation(async r => {
      const id = r.identifier ?? String(pending.length);
      const trigger = r.trigger as Notifications.DateTriggerInput;
      pending.push({ identifier: id, content: r.content, trigger: { type: 'date', value: Number(trigger.date), channelId: trigger.channelId } } as Request);
      if (failure === 'all' || (failure === 'partial' && r.content.data?.key !== 'asr')) throw new Error('AlarmManager rejected the request');
      return id;
    });
    expect(await verifyPrayerSchedule(malmo, prefs)).toMatchObject({ pending: 'none', alerts: [] });
    expect(pending).toHaveLength(0);
    failure = 'partial';
    const result = await verifyPrayerSchedule(malmo, prefs);
    expect([...new Set(result.alerts.map(a => a.key))]).toEqual(['asr']);
    expect(pending.every(r => r.content.data?.key === 'asr')).toBe(true);
    failure = 'none';
    expect((await verifyPrayerSchedule(malmo, prefs)).alerts.some(a => a.key === 'dhuhr')).toBe(true);
  } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: original }); }
});

it('keeps coordinates, county, city and calculation signature out of Android notification extras', async () => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  try {
    await verifyPrayerSchedule(coords, settings);
    expect(pending.length).toBeGreaterThan(0);
    const posted = JSON.stringify(pending.map(r => r.content.data));
    for (const privateValue of [coords.latitude, coords.longitude, coords.name, coords.county, settings.calculationMethod, getDisplayZone()]) {
      expect(posted).not.toContain(String(privateValue));
    }
  } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: original }); }
});

it.each(['channel', 'group', 'unreadable'] as const)('withholds Android delivery proof for a %s block', async failure => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  try {
    if (failure === 'unreadable') jest.mocked(Notifications.getNotificationChannelAsync).mockRejectedValue(new Error('unavailable'));
    else jest.mocked(Notifications.getNotificationChannelAsync).mockResolvedValue({ importance: failure === 'channel' ? Notifications.AndroidImportance.NONE : Notifications.AndroidImportance.DEFAULT, groupId: 'prayers' } as Notifications.NotificationChannel);
    jest.mocked(Notifications.getNotificationChannelGroupAsync).mockResolvedValue({ isBlocked: failure === 'group' } as Notifications.NotificationChannelGroup);
    expect(await verifyPrayerSchedule(coords, settings)).toMatchObject({ alerts: [], pending: failure === 'unreadable' ? 'unknown' : 'none' });
  } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: original }); }
});

it('restores an askable Android draft to the preview after death before the OS request', async () => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  try {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'denied', granted: false, canAskAgain: true } as Notifications.NotificationPermissionsStatus);
    expect(await readReminderAuthorization()).toBe('undetermined');
  } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: original }); }
});

// Expo's reboot receiver retains durable request records after failed native alarm registration.
it('reboot restore failure invalidates prior Android delivery proof', async () => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  try {
    const city = namedPlace(getPlaces().find(p => p.name === 'Malmö')!);
    const prefs = { ...settings, manualLocation: city };
    const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
    const alarms = new Set<string>();
    let unavailable = false;
    function registerAlarm(id: string) {
      if (unavailable) throw new Error('AlarmManager unavailable');
      alarms.add(id);
    }
    schedule.mockImplementation(async request => {
      const identifier = request.identifier!;
      const trigger = request.trigger as Notifications.DateTriggerInput;
      pending = pending.filter(r => r.identifier !== identifier);
      pending.push({ identifier, content: request.content,
        trigger: { type: 'date', value: Number(trigger.date), channelId: trigger.channelId } } as Request);
      registerAlarm(identifier);
      return identifier;
    });
    jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation(async id => {
      pending = pending.filter(r => r.identifier !== id);
      alarms.delete(id);
    });
    const accepted = await verifyPrayerSchedule(city, prefs);
    expect(accepted.alerts).toHaveLength(149);
    alarms.clear();
    unavailable = true;
    for (const request of pending) expect(() => registerAlarm(request.identifier)).toThrow('AlarmManager unavailable');

    resetSyncStateForTests();
    schedule.mockClear();
    expect(await readPrayerEvidence(city, prefs)).toMatchObject({ pending: 'unknown', alerts: [] });
    expect(await verifyPrayerSchedule(city, prefs)).toMatchObject({ alerts: [] });
    expect(alarms.size).toBe(0);
    expect(schedule).toHaveBeenCalled();

    unavailable = false;
    expect((await verifyPrayerSchedule(city, prefs)).alerts).toHaveLength(149);
    expect(alarms.size).toBe(149);
  } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: original }); }
});

// An ordinary process restart keeps the OS alarms alive even when the next native write fails.
it('ordinary cold sync preserves the already armed schedule when registration is unavailable', async () => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  try {
    const city = namedPlace(getPlaces().find(p => p.name === 'Malmö')!);
    const prefs = { ...settings, manualLocation: city };
    const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
    const alarms = new Set<string>();
    let unavailable = false;
    function registerAlarm(id: string) {
      if (unavailable) throw new Error('AlarmManager unavailable');
      alarms.add(id);
    }
    schedule.mockImplementation(async request => {
      const identifier = request.identifier!;
      const trigger = request.trigger as Notifications.DateTriggerInput;
      pending = pending.filter(r => r.identifier !== identifier);
      pending.push({ identifier, content: request.content,
        trigger: { type: 'date', value: Number(trigger.date), channelId: trigger.channelId } } as Request);
      registerAlarm(identifier);
      return identifier;
    });
    jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation(async id => {
      pending = pending.filter(r => r.identifier !== id);
      alarms.delete(id);
    });
    const accepted = await verifyPrayerSchedule(city, prefs);
    expect(accepted.alerts).toHaveLength(149);
    const armed = new Set(alarms);
    resetSyncStateForTests();
    unavailable = true;
    schedule.mockClear();
    expect(await syncPrayerNotifications(city, prefs)).toBe(false);
    expect(schedule).toHaveBeenCalled();
    expect(alarms).toEqual(armed);
    expect(await readPrayerEvidence(city, prefs)).toMatchObject({ pending: 'unknown', alerts: [] });
    unavailable = false;
    expect((await verifyPrayerSchedule(city, prefs)).alerts).toHaveLength(149);
    expect(alarms.size).toBe(149);
  } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: original }); }
});

it('removes only a verified coincident Fajr notification and restores it after a skip', async () => {
  const old = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
  try {
    const daily = { ...settings, fajrAlarm: { daily: true, lead: 0, exception: null } };
    const plan = alarms.alarmPlan(alarms.upcomingFajr(coords, daily, Date.now()), daily.fajrAlarm, Date.now());
    const first = plan.at(0)!;
    jest.replaceProperty(alarms, 'alarmKit', { supported: true } as alarms.AlarmBridge);
    const sync = jest.spyOn(alarms, 'syncFajrAlarms');
    const status = { permission: 'authorized' as const, confirmed: plan.slice(0, 1), active: false, issue: null };
    sync.mockResolvedValue(status);
    const scheduled = () => pending.filter(r => r.content.data?.key === 'fajr').map(r => r.content.data?.prayerAt);
    await syncPrayerNotifications(coords, daily);
    expect(scheduled()).not.toContain(first.fajr);
    expect(scheduled()).toContain(plan.at(1)!.fajr);
    sync.mockResolvedValue({ ...status, confirmed: [], issue: 'unknown' });
    expect(await syncPrayerNotifications(coords, daily)).toBe(false);
    expect(scheduled()).not.toContain(first.fajr);
    expect(scheduled()).toContain(plan.at(1)!.fajr);
    sync.mockResolvedValue(status);
    const advance = { ...daily, notifications: { ...daily.notifications, lead: { ...daily.notifications.lead, fajr: 5 } } };
    await syncPrayerNotifications(coords, advance);
    expect(scheduled()).toContain(first.fajr);
    sync.mockResolvedValue({ ...status, confirmed: [] });
    await syncPrayerNotifications(coords, { ...daily, fajrAlarm: { ...daily.fajrAlarm, exception: { day: first.day, lead: null } } });
    expect(scheduled()).toContain(first.fajr);
  } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: old }); }
});

/** Run on Android and put the platform back. */
async function onAndroid(run: () => Promise<void>) {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  try { await run(); } finally { Object.defineProperty(Platform, 'OS', { configurable: true, value: original }); }
}
const channel = (id: string, over: Partial<Notifications.NotificationChannel> = {}) =>
  ({ id, importance: Notifications.AndroidImportance.HIGH, groupId: 'prayers', ...over }) as Notifications.NotificationChannel;

// The screen promised the next reminder although Android had muted it.
it('knows when Android has turned off the channel of a sound in use, or the whole group', () => onAndroid(async () => {
  const read = jest.mocked(Notifications.getNotificationChannelAsync);
  const group = jest.mocked(Notifications.getNotificationChannelGroupAsync);
  const off = (blocked: string) => async (id: string) =>
    channel(id, id.includes(blocked) ? { importance: Notifications.AndroidImportance.NONE } : {});
  const quietFajr = { ...settings, notifications: { ...settings.notifications, sound: { ...settings.notifications.sound, fajr: 'silent' as const } } };

  read.mockImplementation(off('nothing'));
  expect(await reminderChannelBlocked(settings)).toBe(false);
  read.mockImplementation(off('default'));
  expect(await reminderChannelBlocked(settings)).toBe(true);
  // A channel no enabled reminder uses is the reader's own business.
  read.mockImplementation(off('silent'));
  expect(await reminderChannelBlocked(settings)).toBe(false);
  expect(await reminderChannelBlocked(quietFajr)).toBe(true);
  expect(await reminderChannelBlocked({ ...settings, notifications: { ...settings.notifications, lastThird: true, lastThirdSound: 'silent' } })).toBe(true);
  read.mockImplementation(off('nothing'));
  group.mockResolvedValue({ isBlocked: true } as Notifications.NotificationChannelGroup);
  expect(await reminderChannelBlocked(settings)).toBe(true);
}));

it('does not call an unknown or not yet created channel blocked, and never asks on iOS', async () => {
  const read = jest.mocked(Notifications.getNotificationChannelAsync);
  await onAndroid(async () => {
    read.mockResolvedValue(null);
    expect(await reminderChannelBlocked(settings)).toBe(false);
    read.mockRejectedValue(new Error('unavailable'));
    expect(await reminderChannelBlocked(settings)).toBe(false);
  });
  read.mockClear();
  read.mockResolvedValue(channel('any', { importance: Notifications.AndroidImportance.NONE }));
  expect(await reminderChannelBlocked(settings)).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

it('reads the last reminder iOS holds, not the one planned', async () => {
  expect(await lastScheduledReminder()).toBeNull();
  await syncPrayerNotifications(coords, settings);
  const times = pending.map(r => {
    const { year, month, day, hour, minute, second } = (r.trigger as Notifications.CalendarNotificationTrigger).dateComponents;
    return Date.UTC(year!, month! - 1, day, hour, minute, second);
  }).sort((a, b) => a - b);
  expect(times).toHaveLength(60);
  expect((await lastScheduledReminder())?.getTime()).toBe(times.at(-1));
  // iOS kept only half of them, and another part of the app has a later one.
  const kept = pending.slice(0, 30);
  const foreign = { ...pending.at(-1)!, identifier: 'other', content: { ...pending.at(-1)!.content, data: { source: 'other' } } };
  snapshot = () => [foreign, ...kept];
  expect((await lastScheduledReminder())?.getTime()).toBe(times[29]);
  jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockRejectedValue(new Error('unavailable'));
  expect(await lastScheduledReminder()).toBeNull();
});

// AlarmKit being full costs no reminder, but every background run was reported as failed.
it('a full alarm list does not fail the reminder sync, an unreadable one does', async () => {
  jest.replaceProperty(alarms, 'alarmKit', { supported: true } as alarms.AlarmBridge);
  const sync = jest.spyOn(alarms, 'syncFajrAlarms');
  const status = { permission: 'authorized' as const, confirmed: [], active: false };
  sync.mockResolvedValue({ ...status, issue: 'limited' });
  expect(await syncPrayerNotifications(coords, settings)).toBe(true);
  expect(pending).toHaveLength(60);
  for (const issue of ['failed', 'unknown'] as const) {
    sync.mockResolvedValue({ ...status, issue });
    expect(await syncPrayerNotifications(coords, settings)).toBe(false);
  }
});

it('names the Android channels for their sound, inside the group that says Bönetider', () => onAndroid(async () => {
  const set = jest.mocked(Notifications.setNotificationChannelAsync);
  set.mockClear();
  await syncPrayerNotifications(coords, settings);
  expect(set.mock.calls.map(([, { name, groupId }]) => [name, groupId])).toEqual([['Standardljud', 'prayers'], ['Tyst', 'prayers']]);
}));

// A changed ID or text version would schedule every alert again for a new button.
it('puts Visa qibla on the category the scheduled alerts already have', async () => {
  const set = jest.mocked(Notifications.setNotificationCategoryAsync);
  set.mockClear();
  await syncPrayerNotifications(coords, settings);
  expect(set.mock.calls).toEqual([['prayer-reminder', [
    { identifier: 'open-qibla', buttonTitle: 'Visa qibla', options: { opensAppToForeground: true } },
  ]]]);
  expect(NOTIFICATION_TEXT_VERSION).toBe(1);
});
