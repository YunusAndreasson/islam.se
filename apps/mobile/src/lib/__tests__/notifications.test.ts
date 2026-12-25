import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionStatus } from 'expo-modules-core';
import * as Notifications from 'expo-notifications';

import { Platform } from 'react-native';

import {
  alertsPerDay,
  AVAILABLE_SOUNDS,
  channelIdFor,
  getNotificationPermissionState,
  horizonDays,
  MAX_DAYS_AHEAD,
  nextAlertAt,
  NOTIFY_PRAYERS,
  requestNotificationPermission,
  resetSyncStateForTests,
  syncPrayerNotifications,
} from '@/lib/notifications';
import { foregroundPresentation } from '@/lib/notification-handlers';
import { analytics } from '@/lib/analytics';
import { formatTime } from '@/lib/prayer-times';
import { DEFAULT_ZONE, setDisplayZone, zoneParts } from '@/lib/zone-time';
import { DEFAULT_SETTINGS, type PrayerSettings } from '@/lib/settings/types';
import { first } from '@/test-utils/at';
import { storage } from '@/lib/storage';

// Stockholm — below the Arctic Circle, so all five prayers resolve to valid times
// across the 7-day scheduling window (no polar-circle NaNs to muddy the comparison).
const STOCKHOLM = { latitude: 59.3293, longitude: 18.0686 };

// expo-notifications is mocked in jest.setup.js; read the recorded schedule calls.
const scheduleMock = Notifications.scheduleNotificationAsync as unknown as {
  mock: { calls: [{ content: { title: string; body: string }; trigger: { date: Date } }][] };
  mockClear: () => void;
  mockImplementation: (fn: typeof Notifications.scheduleNotificationAsync) => void;
};
const getPermissionsMock = Notifications.getPermissionsAsync as unknown as jest.MockedFunction<
  typeof Notifications.getPermissionsAsync
>;
const cancelMock = Notifications.cancelAllScheduledNotificationsAsync as unknown as {
  mock: { calls: unknown[] };
};
const cancelScheduledMock = Notifications.cancelScheduledNotificationAsync as unknown as {
  mock: { calls: [string][] };
};
const getAllScheduledMock =
  Notifications.getAllScheduledNotificationsAsync as unknown as jest.MockedFunction<
    typeof Notifications.getAllScheduledNotificationsAsync
  >;
const requestPermissionsMock =
  Notifications.requestPermissionsAsync as unknown as jest.MockedFunction<
    typeof Notifications.requestPermissionsAsync
  >;
const channelMock = Notifications.setNotificationChannelAsync as unknown as jest.MockedFunction<
  typeof Notifications.setNotificationChannelAsync
>;

/** Run `fn` with Platform.OS pinned, then restore — the channel path is Android-only. */
async function withPlatform<T>(os: 'ios' | 'android', run: () => Promise<T>): Promise<T> {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
  try {
    return await run();
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => original });
  }
}

async function waitForPermissionRequest(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    if (getPermissionsMock.mock.calls.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function withNotifications(patch: Partial<PrayerSettings['notifications']>): PrayerSettings {
  return {
    ...DEFAULT_SETTINGS,
    notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true, ...patch },
  };
}

/** Every slot on the SAME heads-up — what the retired scalar `leadMinutes` used to
 *  express. Lead is per-prayer now, so the tests that only care about "some uniform
 *  offset" say so through this rather than hand-writing six identical keys. */
function withUniformLead(
  minutes: number,
  patch: Partial<PrayerSettings['notifications']> = {},
): PrayerSettings {
  return withNotifications({
    lead: {
      fajr: minutes,
      sunrise: minutes,
      dhuhr: minutes,
      asr: minutes,
      maghrib: minutes,
      isha: minutes,
    },
    ...patch,
  });
}

// Read the actual one-shot Android date or the UTC components passed to iOS.
function triggerDate(trigger: unknown): Date {
  const t = trigger as Notifications.CalendarTriggerInput & { date?: Date };
  return t.date ?? new Date(Date.UTC(t.year!, t.month! - 1, t.day, t.hour, t.minute, t.second));
}

// Model the native readback, which uses different trigger fields from a scheduling input.
function nativeRequest(identifier: string, input: Notifications.NotificationRequestInput) {
  const t = input.trigger as Notifications.CalendarTriggerInput & { date?: Date };
  const trigger = t.date ? { type: 'date', value: t.date.getTime(), channelId: t.channelId } :
    { type: 'calendar', repeats: false, dateComponents: { ...t, timeZone: t.timezone } };
  return { identifier, content: input.content, trigger } as Notifications.NotificationRequest;
}

function useNativeQueue() {
  const pending = new Map<string, Notifications.NotificationRequest>();
  scheduleMock.mockImplementation(async input => {
    const id = input.identifier!;
    pending.set(id, nativeRequest(id, input));
    return id;
  });
  getAllScheduledMock.mockImplementation(async () => [...pending.values()]);
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation(async id => { pending.delete(id); });
}

/** Sorted epoch-ms of every notification the last sync scheduled. */
function scheduledTimes(): number[] {
  return scheduleMock.mock.calls
    .map((call) => triggerDate(call[0].trigger).getTime())
    .sort((a, b) => a - b);
}

describe('syncPrayerNotifications lead time', () => {
  beforeEach(async () => {
    scheduleMock.mockClear();
    jest.clearAllMocks();
    scheduleMock.mockImplementation(async () => 'id');
    // clearAllMocks keeps implementations, so a test that stubs the OS's pending list
    // would otherwise leak its orphans into every test after it.
    getAllScheduledMock.mockImplementation(async () => []);
    resetSyncStateForTests();
    await AsyncStorage.clear();
  });

  it('keeps exactly one pending reminder when launched 40 seconds before it fires', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(PINNED_NOW);
    try {
      const settings = withUniformLead(0);
      await syncPrayerNotifications(STOCKHOLM, settings);
      const next = first(scheduleMock.mock.calls.map(([request]) => request)
        .sort((a, b) => triggerDate(a.trigger).getTime() - triggerDate(b.trigger).getTime()), 'next reminder');
      const fireAt = triggerDate(next.trigger).getTime();
      clock.mockReturnValue(fireAt - 40_000);
      const original = (next as Notifications.NotificationRequestInput).identifier!;
      getAllScheduledMock.mockResolvedValue([
        nativeRequest(original, next as Notifications.NotificationRequestInput),
        nativeRequest('duplicate', next as Notifications.NotificationRequestInput),
      ]);
      resetSyncStateForTests();
      scheduleMock.mockClear();

      expect(await syncPrayerNotifications(STOCKHOLM, settings)).toBe(true);
      expect(cancelScheduledMock).not.toHaveBeenCalledWith(original);
      expect(cancelScheduledMock).toHaveBeenCalledWith('duplicate');
      expect(scheduledTimes()).not.toContain(fireAt);
      expect(nextAlertAt(STOCKHOLM, settings, Date.now())?.fireAt.getTime()).toBe(fireAt);
    } finally {
      clock.mockRestore();
    }
  });

  it('keeps the previous evening’s pending last-third reminder after midnight', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-20T21:00:00+01:00'));
    try {
      const settings = withNotifications({
        lastThird: true,
        prayers: { fajr: false, dhuhr: false, asr: false, maghrib: false, isha: false },
      });
      await syncPrayerNotifications(STOCKHOLM, settings);
      const pending = scheduledTimes()[0]!;
      const afterMidnight = Date.parse('2026-11-21T00:15:00+01:00');
      expect(pending).toBeGreaterThan(afterMidnight);
      expect(pending).toBeLessThan(Date.parse('2026-11-21T01:00:00+01:00'));

      clock.mockReturnValue(afterMidnight);
      scheduleMock.mockClear();
      await syncPrayerNotifications(STOCKHOLM, settings);
      expect(scheduledTimes()[0]).toBe(pending);
      const computed = nextAlertAt(STOCKHOLM, settings, afterMidnight)!.fireAt.getTime();
      expect(Math.floor(computed / 1000) * 1000).toBe(pending);
    } finally {
      clock.mockRestore();
    }
  });

  it('fills the following days when an imminent alert expires at the native bridge', async () => {
    // iOS rejects a date trigger that has passed by the time the native call runs.
    // Aborting the horizon there left later days empty after legacy alarms were cleared.
    const settings = withUniformLead(0);
    const imminent = nextAlertAt(STOCKHOLM, settings, PINNED_NOW)!.fireAt.getTime();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(imminent - 10);
    try {
      jest.mocked(Notifications.scheduleNotificationAsync).mockImplementationOnce(async () => {
        clock.mockReturnValue(imminent + 1);
        throw new Error('Trigger date has passed');
      });
      expect(await syncPrayerNotifications(STOCKHOLM, settings)).toBe(true);
      expect(scheduledTimes()).toContain(imminent);
      expect(Math.max(...scheduledTimes())).toBeGreaterThan(imminent + 86_400_000);
    } finally {
      clock.mockRestore();
    }
  });

  it('fires each alert its lead time before the prayer time', async () => {
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    const atPrayerTime = scheduledTimes();

    scheduleMock.mockClear();
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(15));
    const withLead = scheduledTimes();

    expect(atPrayerTime.length).toBeGreaterThan(0);
    expect(withLead.length).toBeGreaterThan(0);

    // The contract: every heads-up fire time maps to a prayer-time fire exactly
    // 15 minutes later. Match the sets rather than their first/last elements: in
    // northern summer Isha can cross midnight and change chronological ordering,
    // while a near-now lead alert may legitimately be skipped.
    const atPrayerSet = new Set(atPrayerTime);
    const matched = withLead.filter((fireAt) => atPrayerSet.has(fireAt + 15 * 60_000));
    // The pending-notification budget can also cut the final day at a different
    // prayer when the near-now skip changes the number of available slots. Thus at
    // most the two horizon edges are unmatched; every interior alert must shift.
    expect(matched.length).toBeGreaterThanOrEqual(Math.min(atPrayerTime.length, withLead.length) - 2);

    // Same prayers scheduled either way — at most one boundary case can differ when
    // shifting earlier brings a near-now prayer below the skip threshold.
    expect(Math.abs(atPrayerTime.length - withLead.length)).toBeLessThanOrEqual(1);
  });

  // The whole point of the notification is glanceability: the bold title must answer
  // "which prayer, how soon", and the lighter body carries the exact clock time. A
  // regression here (countdown buried in the body, or no countdown at all) silently
  // defeats the feature, so lock the copy contract for both lead modes.
  it('leads the title with a countdown when a lead offset is set', async () => {
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(15));
    const { content } = first(first(scheduleMock.mock.calls, 'schedule calls'), 'schedule arg');
    // Title: "<prayer> om 15 min" — the countdown is the headline, not an
    // afterthought. The space before "min" is NBSP (fast mellanslag) so the
    // unit never wraps away from its number in a narrow banner.
    expect(content.title).toMatch(/ om 15 min$/);
    // Body: the durable clock time, its town, and what follows, e.g.
    // "Klockan 14:32 i Stockholm · därefter Maghrib 16:01".
    expect(content.body).toMatch(/^Klockan \d{2}:\d{2} i Stockholm · (därefter \S+|slutar) \d{2}:\d{2}$/);
  });

  it('says it is time now when there is no lead offset', async () => {
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    const { content } = first(first(scheduleMock.mock.calls, 'schedule calls'), 'schedule arg');
    expect(content.title).toMatch(/^Dags för /);
    expect(content.body).toMatch(/^Klockan \d{2}:\d{2} i Stockholm · (därefter \S+|slutar) \d{2}:\d{2}$/);
  });

  it('schedules nothing when notifications are disabled', async () => {
    await syncPrayerNotifications(STOCKHOLM, {
      ...DEFAULT_SETTINGS,
      notifications: { ...DEFAULT_SETTINGS.notifications, enabled: false },
    });
    expect(scheduledTimes()).toHaveLength(0);
  });

  it('cancels only previously scheduled prayer notifications by id', async () => {
    let nextId = 0;
    scheduleMock.mockImplementation(async () => `prayer-${++nextId}`);

    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    const scheduledCount = scheduleMock.mock.calls.length;
    expect(scheduledCount).toBeGreaterThan(0);

    scheduleMock.mockClear();
    await syncPrayerNotifications(STOCKHOLM, {
      ...DEFAULT_SETTINGS,
      notifications: { ...DEFAULT_SETTINGS.notifications, enabled: false },
    });

    expect(cancelMock.mock.calls).toHaveLength(0);
    expect(cancelScheduledMock.mock.calls).toHaveLength(scheduledCount);
    expect(first(first(cancelScheduledMock.mock.calls, 'cancel calls'), 'cancel arg')).toBe('prayer-1');
    expect(scheduleMock.mock.calls).toHaveLength(0);
  });

  it('sweeps up its own orphans when the persisted id list is gone', async () => {
    // THE BUG THIS PREVENTS: the id list is only a cache. A failed AsyncStorage write,
    // a crash between scheduling and persisting, or the user clearing app storage
    // leaves the OS holding alerts the app has forgotten. The next sync then scheduled
    // a SECOND full set on top — every prayer alerting twice — and on iOS, which keeps
    // only the 64 soonest pending requests, the orphans silently pushed genuine later
    // alerts off the end. So the OS's pending list is swept for our own tag too.
    getAllScheduledMock.mockImplementation(async () => [
      { identifier: 'orphan-1', content: { data: { source: 'prayer-times' } } },
      { identifier: 'orphan-2', content: { data: { key: 'asr', source: 'prayer-times' } } },
      // Something else entirely — must survive. The tag is what bounds the sweep.
      { identifier: 'not-ours', content: { data: { source: 'something-else' } } },
      // Malformed / dataless entries must not throw the sweep.
      { identifier: 'bare', content: {} },
    ] as unknown as Notifications.NotificationRequest[]);

    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));

    const cancelled = cancelScheduledMock.mock.calls.map(([id]) => id);
    expect(cancelled).toContain('orphan-1');
    expect(cancelled).toContain('orphan-2');
    expect(cancelled).not.toContain('not-ours');
    expect(cancelled).not.toContain('bare');
  });

  it('waits for the OS pending list before replacing reminders and retries a failed read', async () => {
    // A crash can leave a tagged alarm without a stored ID. Treating an enumeration
    // failure as an empty list created another horizon and stamped the duplicate as synced.
    const settings = withUniformLead(0);
    const orphan: Notifications.NotificationRequest = {
      identifier: 'old-alarm',
      trigger: null,
      content: {
        title: null, subtitle: null, body: null, sound: null, image: null,
        categoryIdentifier: null, threadIdentifier: null, data: { source: 'prayer-times' },
      },
    };
    getAllScheduledMock.mockRejectedValueOnce(new Error('OS list unavailable'))
      .mockResolvedValueOnce([orphan]);

    expect(await syncPrayerNotifications(STOCKHOLM, settings)).toBe(false);
    expect(scheduleMock.mock.calls).toHaveLength(0);
    expect(await syncPrayerNotifications(STOCKHOLM, settings)).toBe(true);
    expect(cancelScheduledMock).toHaveBeenCalledWith('old-alarm');
    expect(scheduleMock.mock.calls.length).toBeGreaterThan(0);
  });

  it('retries an unreadable ID list before replacing untagged legacy alarms', async () => {
    // Builds predating the source tag can be reconciled only by their persisted IDs.
    // Treating a temporary storage failure as an empty list overwrote their only record.
    await storage.setItem('prayerNotificationIds:v1', JSON.stringify(['legacy-alarm']));
    const read = jest.spyOn(storage, 'getItem').mockRejectedValueOnce(new Error('Database busy'));
    try {
      const settings = withUniformLead(0);
      expect(await syncPrayerNotifications(STOCKHOLM, settings)).toBe(false);
      expect(scheduleMock.mock.calls).toHaveLength(0);
      expect(await syncPrayerNotifications(STOCKHOLM, settings)).toBe(true);
      expect(cancelScheduledMock).toHaveBeenCalledWith('legacy-alarm');
      expect(scheduleMock.mock.calls.length).toBeGreaterThan(0);
    } finally {
      read.mockRestore();
    }
  });

  it('tags every scheduled alert so a later sync can find it without storage', async () => {
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    expect(scheduleMock.mock.calls.length).toBeGreaterThan(0);
    for (const [request] of scheduleMock.mock.calls) {
      expect((request.content as { data?: { source?: string } }).data?.source).toBe('prayer-times');
    }
  });

  it('does not let an older enabled sync schedule after a newer disabled sync wins', async () => {
    let resolvePermission!: (value: Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>) => void;
    getPermissionsMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePermission = resolve;
        }),
    );

    const oldSync = syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    await waitForPermissionRequest();

    const newSync = syncPrayerNotifications(STOCKHOLM, {
      ...DEFAULT_SETTINGS,
      notifications: { ...DEFAULT_SETTINGS.notifications, enabled: false },
    });
    resolvePermission({
      ios: { status: Notifications.IosAuthorizationStatus.AUTHORIZED } as NonNullable<Notifications.NotificationPermissionsStatus['ios']>,
      granted: true,
      canAskAgain: true,
      status: PermissionStatus.GRANTED,
      expires: 'never',
    });
    await Promise.all([oldSync, newSync]);

    expect(scheduledTimes()).toHaveLength(0);
  });

  // Regression: a superseded sync used to abandon the notifications it had ALREADY
  // scheduled before noticing it was stale — they were never saved (so no later sync's
  // cancel pass could find them) and never cancelled, leaving orphans that fired as
  // duplicate alerts alongside the newer sync's set. A stale sync must cancel every
  // id it created, not just bail.
  it('cancels its already-scheduled notifications when a newer sync supersedes it mid-run', async () => {
    let nextId = 0;
    let releaseThird!: () => void;
    const thirdScheduled = new Promise<void>((resolveScheduled) => {
      const gate = new Promise<void>((release) => {
        releaseThird = release;
      });
      scheduleMock.mockImplementation(async () => {
        const id = `old-${++nextId}`;
        if (nextId === 3) {
          resolveScheduled();
          await gate; // hold the old sync here while the newer sync wins
        }
        return id;
      });
    });

    const oldSync = syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    await thirdScheduled; // old sync has created old-1, old-2 and is creating old-3

    scheduleMock.mockImplementation(async () => 'new-id');
    const newSync = syncPrayerNotifications(STOCKHOLM, {
      ...DEFAULT_SETTINGS,
      notifications: { ...DEFAULT_SETTINGS.notifications, enabled: false },
    });
    releaseThird();
    await Promise.all([oldSync, newSync]);

    // Every notification the stale sync managed to schedule must be cancelled —
    // including the ones created BEFORE the newer sync started.
    const cancelled = cancelScheduledMock.mock.calls.map((call) => call[0]);
    expect(cancelled).toEqual(expect.arrayContaining(['old-1', 'old-2', 'old-3']));
    // And nothing of the stale run survives in storage for a later sync to trip on.
    expect(await AsyncStorage.getItem('prayerNotificationIds:v1')).toBeNull();
  });

  it('waits for successful siblings of a rejected batch and cancels them when superseded', async () => {
    // ⚠️ PINNED TO A MORNING. The three requests below have to share ONE batch, and a batch is
    // one day's alerts still ahead of `now`. On the real clock, from mid-afternoon on, today
    // has fewer than three left: the rejected second request then ends the sync before a
    // third exists, `started` never resolves, and the test hangs until jest's timeout. It did
    // exactly that from about 13:00 Stockholm time on an unchanged commit (2026-11-21).
    jest.useFakeTimers({ now: PINNED_NOW, doNotFake: [...REAL_TIMER_APIS] });
    const pending = new Set<string>();
    let nextId = 0;
    let releaseLate!: () => void;
    const late = new Promise<void>((resolve) => { releaseLate = resolve; });
    let batchStarted!: () => void;
    const started = new Promise<void>((resolve) => { batchStarted = resolve; });
    scheduleMock.mockImplementation(async () => {
      const id = `partial-${++nextId}`;
      if (nextId === 2) throw new Error('OS scheduling failed');
      if (nextId === 3) {
        batchStarted();
        await late;
      }
      pending.add(id);
      return id;
    });
    const cancel = Notifications.cancelScheduledNotificationAsync as jest.MockedFunction<
      typeof Notifications.cancelScheduledNotificationAsync
    >;
    cancel.mockImplementation(async (id) => { pending.delete(id); });
    try {
      const oldSync = syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
      await started;
      const disabledSync = syncPrayerNotifications(STOCKHOLM, withNotifications({ enabled: false }));
      releaseLate();
      await Promise.all([oldSync, disabledSync]);
      expect(nextId).toBeGreaterThanOrEqual(3);
      expect(pending.size).toBe(0);
      expect(await AsyncStorage.getItem('prayerNotificationIds:v1')).toBeNull();
    } finally {
      cancel.mockImplementation(async () => undefined);
      jest.useRealTimers();
    }
  });

  it('does not replace alarms when cancellation fails, and retries on the next sync', async () => {
    let nextId = 0;
    scheduleMock.mockImplementation(async () => `cancel-retry-${++nextId}`);
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    const originalIds = await AsyncStorage.getItem('prayerNotificationIds:v1');
    scheduleMock.mockClear();
    const cancel = Notifications.cancelScheduledNotificationAsync as jest.MockedFunction<
      typeof Notifications.cancelScheduledNotificationAsync
    >;
    cancel.mockRejectedValueOnce(new Error('OS cancellation failed'));
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(15));
    expect(scheduleMock.mock.calls).toHaveLength(0);
    expect(await AsyncStorage.getItem('prayerNotificationIds:v1')).toBe(originalIds);

    await syncPrayerNotifications(STOCKHOLM, withUniformLead(15));
    expect(scheduleMock.mock.calls.length).toBeGreaterThan(0);
    expect(await AsyncStorage.getItem('prayerNotificationIds:v1')).not.toBe(originalIds);
  });
});

// The permission layer guards a resource that cannot be replenished: iOS grants exactly
// ONE notification prompt per install. Everything here protects that single shot, or the
// correctness of reading the answer back.
describe('notification permission', () => {
  beforeEach(async () => {
    scheduleMock.mockClear();
    jest.clearAllMocks();
    scheduleMock.mockImplementation(async () => 'id');
    // clearAllMocks keeps implementations, so a test that stubs the OS's pending list
    // would otherwise leak its orphans into every test after it.
    getAllScheduledMock.mockImplementation(async () => []);
    resetSyncStateForTests();
    await AsyncStorage.clear();
  });

  // THE load-bearing invariant. syncPrayerNotifications runs on mount and on every
  // AppState → 'active', so if it ever asks, the OS dialog appears with no tap behind it
  // and a reflexive "Don't allow" permanently kills prayer reminders. It must only ever
  // READ. (This used to call requestNotificationPermission('settings') internally.)
  it('never prompts from a background sync, even when permission is undetermined', async () => {
    getPermissionsMock.mockResolvedValue({
      granted: false,
      canAskAgain: true,
      status: PermissionStatus.UNDETERMINED,
      expires: 'never',
    });

    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));

    expect(requestPermissionsMock).not.toHaveBeenCalled();
    // And with no permission it must not schedule either.
    expect(scheduledTimes()).toHaveLength(0);
  });

  // A same-day stamp used to hide a permission change in system settings, so reminders the
  // system had dropped were not restored on the next grant. What is still in the queue stays:
  // see »while the phone does not allow reminders« in reminder-set.test.ts.
  it('registers nothing without permission, and fills the schedule again on grant', async () => {
    const grant = { granted: true, canAskAgain: true, status: PermissionStatus.GRANTED, expires: 'never' as const };
    const settings = withUniformLead(0);
    getPermissionsMock.mockResolvedValue(grant);
    await syncPrayerNotifications(STOCKHOLM, settings);
    expect(scheduledTimes().length).toBeGreaterThan(0);

    scheduleMock.mockClear();
    getPermissionsMock.mockResolvedValueOnce({ ...grant, granted: false, status: PermissionStatus.DENIED });
    await syncPrayerNotifications(STOCKHOLM, settings);
    expect(scheduledTimes()).toHaveLength(0);

    await syncPrayerNotifications(STOCKHOLM, settings);
    expect(scheduledTimes().length).toBeGreaterThan(0);
  });

  // iOS provisional ("quiet") authorization delivers everything we schedule but reports
  // granted:false. Reading only `.granted` told those users their reminders were blocked
  // while the alerts were in fact arriving — and made the sync refuse to schedule at all.
  it('treats iOS provisional authorization as allowed', async () => {
    getPermissionsMock.mockResolvedValue({
      granted: false,
      canAskAgain: true,
      status: PermissionStatus.UNDETERMINED,
      expires: 'never',
      ios: { status: Notifications.IosAuthorizationStatus.PROVISIONAL },
    } as unknown as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);

    expect(await getNotificationPermissionState()).toBe('granted');
    // Not just cosmetic: the sync must actually schedule for a provisional user.
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    expect(scheduledTimes().length).toBeGreaterThan(0);
  });

  it('reports denied only when the OS will not ask again', async () => {
    getPermissionsMock.mockResolvedValue({
      granted: false,
      canAskAgain: false,
      status: PermissionStatus.DENIED,
      expires: 'never',
    });
    expect(await getNotificationPermissionState()).toBe('denied');

    getPermissionsMock.mockResolvedValue({
      granted: false,
      canAskAgain: true,
      status: PermissionStatus.UNDETERMINED,
      expires: 'never',
    });
    expect(await getNotificationPermissionState()).toBe('undetermined');
  });

  // Android 13+ returns the same denied/askable response before the first
  // dialog and after one refusal. A passive read must remember the difference.
  it('remembers the Android refusal while allowing a deliberate settings retry', async () => {
    const refused = {
      granted: false, canAskAgain: true, status: PermissionStatus.DENIED, expires: 'never' as const,
    };
    getPermissionsMock.mockResolvedValue(refused);
    requestPermissionsMock.mockResolvedValueOnce(refused).mockResolvedValueOnce({
      ...refused, granted: true, status: PermissionStatus.GRANTED,
    });
    await withPlatform('android', async () => {
      expect(await getNotificationPermissionState()).toBe('undetermined');
      expect(await requestNotificationPermission('intro')).toBe('denied');
      expect(await getNotificationPermissionState()).toBe('denied');
      expect(await requestNotificationPermission('settings')).toBe('granted');
      expect(requestPermissionsMock).toHaveBeenCalledTimes(2);
    });
  });

  // Android 13+ shows the POST_NOTIFICATIONS dialog only once a channel exists — expo's
  // own permission example creates the channel first for exactly this reason. Requesting
  // before creating it (the previous order) can leave the prompt unshown, which looks
  // identical to a user who declined.
  it('creates every Android channel before asking for permission', async () => {
    getPermissionsMock.mockResolvedValue({
      granted: false,
      canAskAgain: true,
      status: PermissionStatus.UNDETERMINED,
      expires: 'never',
    });

    const order: string[] = [];
    channelMock.mockImplementation(async () => {
      order.push('channel');
      return null;
    });
    requestPermissionsMock.mockImplementation(async () => {
      order.push('request');
      return {
        ios: { status: Notifications.IosAuthorizationStatus.AUTHORIZED } as NonNullable<Notifications.NotificationPermissionsStatus['ios']>,
      granted: true,
        canAskAgain: true,
        status: PermissionStatus.GRANTED,
        expires: 'never',
      };
    });

    await withPlatform('android', () => requestNotificationPermission('settings'));

    // A sound choice IS a channel (Android freezes a channel's sound at creation), so
    // there is one per available sound now — but the ORDERING contract is unchanged and
    // is what this test exists for: every channel exists before the prompt fires.
    expect(order[order.length - 1]).toBe('request');
    expect(order.filter((step) => step === 'channel')).toHaveLength(AVAILABLE_SOUNDS.length);
    expect(order.indexOf('request')).toBe(order.length - 1);
  });

  // The handler sets shouldSetBadge:false and nothing in the app ever writes a badge
  // count, so asking for badge authorization would claim a capability we never exercise.
  it('asks for alert and sound but not badge', async () => {
    getPermissionsMock.mockResolvedValue({
      granted: false,
      canAskAgain: true,
      status: PermissionStatus.UNDETERMINED,
      expires: 'never',
    });

    await requestNotificationPermission('settings');

    expect(requestPermissionsMock).toHaveBeenCalledWith({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    });
  });

  // Asking again after a hard denial is a silent no-op at the OS level, so spending a
  // round-trip on it would just return a confusing "undetermined-looking" result. Report
  // the truth so the caller can offer the system-settings route instead.
  it('does not re-ask once the OS refuses to ask again', async () => {
    getPermissionsMock.mockResolvedValue({
      granted: false,
      canAskAgain: false,
      status: PermissionStatus.DENIED,
      expires: 'never',
    });

    expect(await requestNotificationPermission('settings')).toBe('denied');
    expect(requestPermissionsMock).not.toHaveBeenCalled();
  });

  it('reports granted without prompting when permission is already held', async () => {
    getPermissionsMock.mockResolvedValue({
      ios: { status: Notifications.IosAuthorizationStatus.AUTHORIZED } as NonNullable<Notifications.NotificationPermissionsStatus['ios']>,
      granted: true,
      canAskAgain: true,
      status: PermissionStatus.GRANTED,
      expires: 'never',
    });

    expect(await requestNotificationPermission('settings')).toBe('granted');
    expect(requestPermissionsMock).not.toHaveBeenCalled();
  });

  // Permission Prompt Shown means the dialog was on screen. An already-answered permission
  // shows nothing, and counting those asks as prompts would make every surface's opt-in
  // rate look like a refusal rate.
/** analytics.track, recorded: what each test reads back is exactly what was sent. */
const spyOnTrack = () => jest.spyOn(analytics, 'track').mockResolvedValue(undefined);

  describe('what it reports', () => {
    let track: ReturnType<typeof spyOnTrack>;
    beforeEach(() => {
      track = spyOnTrack();
    });
    afterEach(() => {
      track.mockRestore();
      // Back to jest.setup's granted world: the suites below schedule, and a leftover refusal
      // would make them schedule nothing.
      const granted = { granted: true, canAskAgain: true, status: PermissionStatus.GRANTED, expires: 'never' as const };
      getPermissionsMock.mockResolvedValue(granted);
      requestPermissionsMock.mockResolvedValue(granted);
    });

    it('reports the dialog and its answer when the OS will ask', async () => {
      getPermissionsMock.mockResolvedValue({
        granted: false,
        canAskAgain: true,
        status: PermissionStatus.UNDETERMINED,
        expires: 'never',
      });
      requestPermissionsMock.mockResolvedValue({
        granted: false,
        canAskAgain: false,
        status: PermissionStatus.DENIED,
        expires: 'never',
      });
      await requestNotificationPermission('map_card');
      expect(track.mock.calls).toEqual([
        ['Permission Prompt Shown', { permission: 'notifications', primed: true, source: 'map_card' }],
        [
          'Permission Result',
          { permission: 'notifications', granted: false, primed: true, prompted: true, source: 'map_card' },
        ],
      ]);
    });

    it('reports only the answer, unprompted, when the OS has already decided', async () => {
      getPermissionsMock.mockResolvedValue({
        ios: { status: Notifications.IosAuthorizationStatus.AUTHORIZED } as NonNullable<Notifications.NotificationPermissionsStatus['ios']>,
      granted: true,
        canAskAgain: true,
        status: PermissionStatus.GRANTED,
        expires: 'never',
      });
      await requestNotificationPermission('settings');
      getPermissionsMock.mockResolvedValue({
        granted: false,
        canAskAgain: false,
        status: PermissionStatus.DENIED,
        expires: 'never',
      });
      await requestNotificationPermission('intro');
      expect(track.mock.calls).toEqual([
        [
          'Permission Result',
          { permission: 'notifications', granted: true, primed: false, prompted: false, source: 'settings' },
        ],
        [
          'Permission Result',
          { permission: 'notifications', granted: false, primed: true, prompted: false, source: 'intro' },
        ],
      ]);
    });
  });
});

// The alert content the scheduler produced, typed loosely — jest.setup's mock records the
// raw argument object, and these tests reach into fields the narrow mock type omits.
type ScheduledCall = {
  content: {
    title: string;
    body: string;
    sound: unknown;
    data?: { silent?: boolean };
    interruptionLevel?: string;
  };
  trigger: { date: Date; channelId?: string };
};
const scheduled = (): ScheduledCall[] =>
  (scheduleMock.mock.calls as unknown as [ScheduledCall][]).map((c) => c[0]);

/** How many distinct Stockholm calendar days the last sync covered. */
function daysSpanned(): number {
  const days = scheduled().map((c) => {
    const { y, mo, d } = zoneParts(triggerDate(c.trigger).getTime());
    return `${y}-${mo}-${d}`;
  });
  return new Set(days).size;
}

function onlyPrayers(...keys: readonly string[]): PrayerSettings['notifications']['prayers'] {
  return {
    fajr: keys.includes('fajr'),
    dhuhr: keys.includes('dhuhr'),
    asr: keys.includes('asr'),
    maghrib: keys.includes('maghrib'),
    isha: keys.includes('isha'),
  };
}

// The horizon is the app's core promise made durable: reminders must keep arriving for
// as long as the platform will hold them, not stop a week after the user last opened the
// app. iOS caps PENDING requests at 64 and silently drops the rest, so the window has to
// be derived from how many alerts a day actually produces.
// A fixed Stockholm mid-morning, for the same reason day-navigation.test.tsx pins one:
// `daysSpanned()` counts the distinct calendar days the sync covered, and late in the day
// the FIRST day contributes nothing (its prayers are already past) — so the Android
// horizon measured 29 rather than MAX_DAYS_AHEAD every evening, on an unchanged commit.
// Only `Date` is faked; the timer APIs stay real so the awaits below behave normally.
const PINNED_NOW = Date.UTC(2026, 4, 20, 7, 0, 0); // 20 May 2026, 09:00 Europe/Stockholm
const REAL_TIMER_APIS = [
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'clearImmediate',
  'nextTick',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'performance',
  'hrtime',
] as const;

describe('notification horizon', () => {
  beforeEach(async () => {
    jest.useFakeTimers({ now: PINNED_NOW, doNotFake: [...REAL_TIMER_APIS] });
    scheduleMock.mockClear();
    jest.clearAllMocks();
    scheduleMock.mockImplementation(async () => 'id');
    // clearAllMocks keeps implementations, so a test that stubs the OS's pending list
    // would otherwise leak its orphans into every test after it.
    getAllScheduledMock.mockImplementation(async () => []);
    resetSyncStateForTests();
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('divides the budget by the per-day alert count, clamped to the month', () => {
    expect(horizonDays(6, 60)).toBe(10);
    expect(horizonDays(5, 60)).toBe(12); // today's 7-day window was 35 of 64 slots
    expect(horizonDays(3, 60)).toBe(20);
    expect(horizonDays(1, 60)).toBe(MAX_DAYS_AHEAD); // clamped, not 60 days
    expect(horizonDays(0, 60)).toBe(0);
    expect(horizonDays(6, 400)).toBe(MAX_DAYS_AHEAD); // Android: clamped, not 66
  });

  it('counts the enabled prayers plus the two optional non-prayer markers', () => {
    const n = DEFAULT_SETTINGS.notifications;
    expect(alertsPerDay(n)).toBe(5);
    expect(alertsPerDay({ ...n, fajrWindowEnd: true })).toBe(6);
    expect(alertsPerDay({ ...n, lastThird: true })).toBe(6);
    // Both markers on: the horizon math must see 7, or the scheduler over-books the
    // platform's pending budget and the last days of the run are silently dropped.
    expect(alertsPerDay({ ...n, fajrWindowEnd: true, lastThird: true })).toBe(7);
    expect(alertsPerDay({ ...n, prayers: onlyPrayers('fajr') })).toBe(1);
    expect(alertsPerDay({ ...n, prayers: onlyPrayers() })).toBe(0);
  });

  it('reaches further ahead when fewer prayers are enabled', async () => {
    await withPlatform('ios', async () => {
      await syncPrayerNotifications(STOCKHOLM, withUniformLead(0, { fajrWindowEnd: true }));
      const dense = daysSpanned();
      const denseCalls = scheduleMock.mock.calls.length;

      scheduleMock.mockClear();
      resetSyncStateForTests();
      await AsyncStorage.clear();
      await syncPrayerNotifications(
        STOCKHOLM,
        withUniformLead(0, { prayers: onlyPrayers('fajr') }),
      );
      const sparse = daysSpanned();

      // The adaptation is the contract, not the exact day counts — a budget tweak must
      // not churn this test.
      expect(sparse).toBeGreaterThan(dense);
      expect(denseCalls).toBeLessThan(64);
      expect(scheduleMock.mock.calls.length).toBeLessThan(64);
    });
  });

  it('never exceeds the iOS pending cap for any enabled combination', async () => {
    const keys = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
    await withPlatform('ios', async () => {
      for (let count = 1; count <= keys.length; count++) {
        for (const windowEnd of [false, true]) {
          scheduleMock.mockClear();
          resetSyncStateForTests();
          await AsyncStorage.clear();
          await syncPrayerNotifications(
            STOCKHOLM,
            withUniformLead(0, {
              prayers: onlyPrayers(...keys.slice(0, count)),
              fajrWindowEnd: windowEnd,
            }),
          );
          // 64 is a hard platform limit: past it iOS drops requests silently, so a
          // regression here loses the FURTHEST-OUT reminders with no error anywhere.
          expect(scheduleMock.mock.calls.length).toBeLessThan(64);
        }
      }
    });
  });

  it('uses a much longer window on Android, which has no pending cap', async () => {
    await withPlatform('android', async () => {
      await syncPrayerNotifications(STOCKHOLM, withUniformLead(0, { fajrWindowEnd: true }));
      expect(daysSpanned()).toBe(MAX_DAYS_AHEAD);
      expect(scheduleMock.mock.calls.length).toBeLessThanOrEqual(400);
    });
  });

  // syncPrayerNotifications runs on mount AND every foreground. At a 30-day Android
  // horizon an unguarded re-sync is 180 cancels + 180 schedules, a dozen times a day.
  it('skips redundant registrations when the native set is already correct', async () => {
    useNativeQueue();
    const settings = withUniformLead(0);
    await syncPrayerNotifications(STOCKHOLM, settings);
    expect(scheduleMock.mock.calls.length).toBeGreaterThan(0);

    scheduleMock.mockClear();
    await syncPrayerNotifications(STOCKHOLM, settings);
    expect(scheduleMock.mock.calls).toHaveLength(0);
  });

  it('restores the original schedule when settings change back during a pending replacement', async () => {
    const pending = new Map<string, Parameters<typeof Notifications.scheduleNotificationAsync>[0]>();
    let nextId = 0;
    scheduleMock.mockImplementation(async (request) => {
      const id = `prayer-${++nextId}`;
      pending.set(id, request);
      return id;
    });
    const cancel = Notifications.cancelScheduledNotificationAsync as jest.MockedFunction<
      typeof Notifications.cancelScheduledNotificationAsync
    >;
    cancel.mockImplementation(async (id) => { pending.delete(id); });
    getAllScheduledMock.mockImplementation(async () => [...pending].map(([id, request]) => nativeRequest(id, request)));

    const original = withUniformLead(0);
    await syncPrayerNotifications(STOCKHOLM, original);
    const originalDates = [...pending.values()].map((request) =>
      triggerDate(request.trigger).getTime()).sort((a, b) => a - b);
    expect(originalDates.length).toBeGreaterThan(0);

    let releaseCancellation!: () => void;
    const cancellationGate = new Promise<void>((resolve) => { releaseCancellation = resolve; });
    let signalCancellation!: () => void;
    const cancellationStarted = new Promise<void>((resolve) => { signalCancellation = resolve; });
    cancel.mockImplementationOnce(async (id) => {
      pending.delete(id);
      signalCancellation();
      await cancellationGate;
    });
    const replacement = syncPrayerNotifications(STOCKHOLM, withUniformLead(15));
    await cancellationStarted;
    const countAtCancellation = pending.size;
    const restored = syncPrayerNotifications(STOCKHOLM, original);
    releaseCancellation();
    await Promise.all([replacement, restored]);
    // Swaps now keep the old or verified new request for each desired slot.
    expect(countAtCancellation).toBeGreaterThan(0);

    expect([...pending.values()].map((request) =>
      triggerDate(request.trigger).getTime()).sort((a, b) => a - b)).toEqual(originalDates);
    expect(new Set(JSON.parse((await AsyncStorage.getItem('prayerNotificationIds:v1'))!))).toEqual(new Set(pending.keys()));
    cancel.mockImplementation(async () => undefined);
  });

  it('re-syncs when a prayer is toggled off', async () => {
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    scheduleMock.mockClear();
    await syncPrayerNotifications(
      STOCKHOLM,
      withUniformLead(0, { prayers: onlyPrayers('fajr', 'dhuhr', 'asr', 'maghrib') }),
    );
    expect(scheduleMock.mock.calls.length).toBeGreaterThan(0);
  });

  it('re-syncs when the reader has moved to another timezone', async () => {
    // Subtle, and the reason the display zone is in the stamp at all. The trigger INSTANTS
    // do not move — those come from the coordinate and the calendar date, which have not
    // changed. What moves is what the alert SAYS: its body is built with formatTime, so a
    // notification written in Stockholm and delivered in Mecka would announce a Stockholm
    // clock time for a prayer arriving on the Mecka one. Without the zone in the stamp that
    // text stays wrong until the calendar date happens to roll over.
    const settings = withUniformLead(0);
    await syncPrayerNotifications(STOCKHOLM, settings);
    scheduleMock.mockClear();

    setDisplayZone('Asia/Riyadh');
    try {
      await syncPrayerNotifications(STOCKHOLM, settings);
      expect(scheduleMock.mock.calls.length).toBeGreaterThan(0);
    } finally {
      setDisplayZone(DEFAULT_ZONE);
    }
  });
});

// A sound choice is an Android CHANNEL (a channel's sound is frozen at creation) and an
// iOS content field. Getting the two confused silently makes every alert audible, or
// every alert mute — with nothing in the UI to show for it.
describe('notification sounds', () => {
  beforeEach(async () => {
    scheduleMock.mockClear();
    jest.clearAllMocks();
    scheduleMock.mockImplementation(async () => 'id');
    // clearAllMocks keeps implementations, so a test that stubs the OS's pending list
    // would otherwise leak its orphans into every test after it.
    getAllScheduledMock.mockImplementation(async () => []);
    resetSyncStateForTests();
    await AsyncStorage.clear();
  });

  it('routes each alert to the channel matching its sound choice', async () => {
    await withPlatform('android', async () => {
      await syncPrayerNotifications(
        STOCKHOLM,
        withUniformLead(0, {
          sound: { ...DEFAULT_SETTINGS.notifications.sound, fajr: 'silent' },
        }),
      );
      const byTitle = (needle: string) =>
        scheduled().filter((c) => c.content.title.includes(needle));
      expect(byTitle('Fajr').length).toBeGreaterThan(0);
      for (const call of byTitle('Fajr')) {
        expect(call.trigger.channelId).toBe(channelIdFor('silent'));
      }
      for (const call of byTitle('Maghrib')) {
        expect(call.trigger.channelId).toBe(channelIdFor('default'));
      }
    });
  });

  // THE PLATFORM CONTRACT: expo's native channel manager keys off containsKey("sound").
  // ABSENT means the system default tone; present-and-null means no sound at all. Passing
  // some "default" string instead would make Android hunt res/raw for a file named
  // "default", find nothing, and fall back — and passing nothing for the silent channel
  // would make a "Tyst" choice audible.
  it('omits sound entirely for the default channel and nulls it for the silent one', async () => {
    await withPlatform('android', async () => {
      await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
      const configs = new Map(
        (channelMock.mock.calls as unknown as [string, Record<string, unknown>][]).map(
          ([id, cfg]) => [id, cfg],
        ),
      );
      const dflt = configs.get(channelIdFor('default'));
      const silent = configs.get(channelIdFor('silent'));
      expect(dflt).toBeDefined();
      expect(silent).toBeDefined();
      expect('sound' in (dflt as object)).toBe(false);
      expect(silent).toHaveProperty('sound', null);
    });
  });

  it('retires the pre-v2 channel, which can never be given a new sound', async () => {
    await withPlatform('android', async () => {
      await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
      expect(Notifications.deleteNotificationChannelAsync).toHaveBeenCalledWith('prayers');
    });
  });

  it('silences the iOS notification and flags it for the foreground handler', async () => {
    await withPlatform('ios', async () => {
      await syncPrayerNotifications(
        STOCKHOLM,
        withUniformLead(0, {
          sound: { ...DEFAULT_SETTINGS.notifications.sound, fajr: 'silent' },
        }),
      );
      const fajr = scheduled().filter((c) => c.content.title.includes('Fajr'));
      const other = scheduled().filter((c) => c.content.title.includes('Maghrib'));
      expect(fajr.length).toBeGreaterThan(0);
      for (const call of fajr) {
        expect(call.content.sound).toBe(false);
        // The handler would otherwise force sound on whenever the app is foregrounded.
        expect(call.content.data?.silent).toBe(true);
      }
      for (const call of other) {
        expect(call.content.sound).toBe(true);
        expect(call.content.data?.silent).toBe(false);
      }
    });
  });

  it('mutes a silent alert in the foreground on iOS, but defers to the channel on Android', async () => {
    // Two platforms, two meanings for one flag. On iOS the returned behaviour IS the
    // foreground presentation, so silence has to be decided here. On Android the channel
    // already carries the sound — and expo maps shouldPlaySound:false onto
    // NotificationCompat.setSilent(true), which suppresses the HEADS-UP BANNER too. A
    // "Tyst" prayer alert therefore used to slip into the shade unseen while the user was
    // looking at the app. If this test fails, that silent-means-invisible bug is back.
    await withPlatform('ios', async () => {
      expect(foregroundPresentation(true).shouldPlaySound).toBe(false);
      expect(foregroundPresentation(false).shouldPlaySound).toBe(true);
    });
    await withPlatform('android', async () => {
      expect(foregroundPresentation(true).shouldPlaySound).toBe(true);
      expect(foregroundPresentation(false).shouldPlaySound).toBe(true);
    });
    // Either way the alert is shown — that is the whole point of handling it.
    expect(foregroundPresentation(true).shouldShowBanner).toBe(true);
    expect(foregroundPresentation(true).shouldShowList).toBe(true);
    // Nothing in the app writes a badge count, and permission is never requested for
    // one, so claiming a badge here would be claiming a capability we don't have.
    expect(foregroundPresentation(true).shouldSetBadge).toBe(false);
  });

  // Ships-without-a-file is the whole design: the plumbing exists, the audio does not.
  it('falls back to the system sound when no adhan file is bundled', async () => {
    await withPlatform('android', async () => {
      await syncPrayerNotifications(
        STOCKHOLM,
        withUniformLead(0, {
          sound: { ...DEFAULT_SETTINGS.notifications.sound, isha: 'adhan' },
        }),
      );
      const isha = scheduled().filter((c) => c.content.title.includes('Isha'));
      for (const call of isha) {
        expect(call.content.sound).toBe(true);
        expect(call.trigger.channelId).toBe(channelIdFor('default'));
      }
    });
  });
});

// Shurūq is the END of Fajr's window, not a prayer. That framing is load-bearing in both
// the code and the copy, so it is offered through its own flag rather than as a sixth
// entry in NOTIFY_PRAYERS.
describe('Fajr-window alert', () => {
  beforeEach(async () => {
    scheduleMock.mockClear();
    jest.clearAllMocks();
    scheduleMock.mockImplementation(async () => 'id');
    // clearAllMocks keeps implementations, so a test that stubs the OS's pending list
    // would otherwise leak its orphans into every test after it.
    getAllScheduledMock.mockImplementation(async () => []);
    resetSyncStateForTests();
    await AsyncStorage.clear();
  });

  it('keeps sunrise out of the obligatory-prayer list', () => {
    expect(NOTIFY_PRAYERS).not.toContain('sunrise');
  });

  it('schedules no window alert by default', async () => {
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    expect(scheduled().filter((c) => /Fajr-tiden/.test(c.content.title))).toHaveLength(0);
  });

  it('warns before the window closes when enabled', async () => {
    await syncPrayerNotifications(
      STOCKHOLM,
      withNotifications({
        fajrWindowEnd: true,
        lead: { ...DEFAULT_SETTINGS.notifications.lead, sunrise: 15 },
      }),
    );
    const warnings = scheduled().filter((c) => /Fajr-tiden/.test(c.content.title));
    expect(warnings.length).toBeGreaterThan(0);
    // Literal NBSP before the unit, like every other numeral+unit pair in the app.
    expect(first(warnings, 'fajr-window warnings').content.title).toBe('Fajr-tiden slutar om 15 min');
    expect(first(warnings, 'fajr-window warnings').content.body).toMatch(/^Soluppgång \d{2}:\d{2} i Stockholm$/);
  });

  it('says the window is closed when there is no lead', async () => {
    await syncPrayerNotifications(
      STOCKHOLM,
      withNotifications({
        fajrWindowEnd: true,
        lead: { ...DEFAULT_SETTINGS.notifications.lead, sunrise: 0 },
      }),
    );
    const warnings = scheduled().filter((c) => /Fajr-tiden/.test(c.content.title));
    expect(warnings.length).toBeGreaterThan(0);
    expect(first(warnings, 'fajr-window warnings').content.title).toBe('Fajr-tiden är slut');
  });
});

// The night's last third is the second non-prayer alert, and the only one that is not
// keyed by a PrayerKey at all. It rides outside the PRAYER_ORDER loop; these tests are the
// guard that it did not get quietly folded back in (which would put it in the "Gäller
// alla" bulk controls and in the per-prayer settings list, where it does not belong).
describe('night’s-last-third alert', () => {
  beforeEach(async () => {
    scheduleMock.mockClear();
    jest.clearAllMocks();
    scheduleMock.mockImplementation(async () => 'id');
    getAllScheduledMock.mockImplementation(async () => []);
    resetSyncStateForTests();
    await AsyncStorage.clear();
  });

  const nightAlerts = () => scheduled().filter((c) => /sista tredjedel/i.test(c.content.title));

  it('schedules nothing by default', async () => {
    await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
    expect(nightAlerts()).toHaveLength(0);
  });

  it('fires at the moment the last third begins, with no lead', async () => {
    await syncPrayerNotifications(STOCKHOLM, withNotifications({ lastThird: true }));
    const alerts = nightAlerts();
    expect(alerts.length).toBeGreaterThan(0);
    expect(first(alerts, 'night alerts').content.title).toBe('Nattens sista tredjedel');
    // The body names the trigger instant itself — there is no lead to reconcile, so any
    // divergence here means the alert is claiming a time it will not fire at.
    expect(first(alerts, 'night alerts').content.body).toBe(`Klockan ${formatTime(triggerDate(first(alerts, 'night alerts').trigger))} i Stockholm`);
  });

  it('is a formal reminder like the prayers: time-sensitive, on the chosen channel', async () => {
    await withPlatform('android', async () => {
      await syncPrayerNotifications(
        STOCKHOLM,
        withNotifications({ lastThird: true, lastThirdSound: 'silent' }),
      );
      const alert = first(nightAlerts(), 'night alerts');
      expect(alert.content.interruptionLevel).toBe('timeSensitive');
      expect(alert.content.data?.silent).toBe(true);
      expect(alert.trigger.channelId).toBe(channelIdFor('silent'));
    });
  });

  // Its sound is a scalar beside the per-prayer records, so a per-prayer sound must not
  // reach it and vice versa — that separation is what keeps "Gäller alla" honest when it
  // says it changes all the PRAYERS.
  it('takes its sound from lastThirdSound, not from the per-prayer records', async () => {
    await withPlatform('android', async () => {
      await syncPrayerNotifications(
        STOCKHOLM,
        withNotifications({
          lastThird: true,
          lastThirdSound: 'silent',
          sound: {
            fajr: 'default',
            sunrise: 'default',
            dhuhr: 'default',
            asr: 'default',
            maghrib: 'default',
            isha: 'default',
          },
        }),
      );
      expect(first(nightAlerts(), 'night alerts').trigger.channelId).toBe(channelIdFor('silent'));
    });
  });

  it('costs a day of horizon, exactly as the Fajr-window marker does', async () => {
    await withPlatform('ios', async () => {
      await syncPrayerNotifications(STOCKHOLM, withUniformLead(0));
      const withoutIt = daysSpanned();

      scheduleMock.mockClear();
      resetSyncStateForTests();
      await AsyncStorage.clear();
      await syncPrayerNotifications(STOCKHOLM, withUniformLead(0, { lastThird: true }));
      // 5 alerts/day reaches further than 6 under the same fixed pending budget. If this
      // ever comes out equal, alertsPerDay stopped counting the night alert and the run is
      // over-booking the OS.
      expect(daysSpanned()).toBeLessThan(withoutIt);
    });
  });
});

describe('how an alert is delivered and grouped', () => {
  type DeliveredCall = {
    content: { threadIdentifier?: string };
    trigger: { delivery?: string };
  };
  const delivered = (): DeliveredCall[] => scheduled() as unknown as DeliveredCall[];
  const exactAlarmMock = jest.mocked(Notifications.getExactAlarmPermissionsAsync);
  const permission = (granted: boolean) => ({
    granted,
    status: granted ? PermissionStatus.GRANTED : PermissionStatus.DENIED,
    canAskAgain: true,
    expires: 'never' as const,
  });

  beforeEach(async () => {
    jest.useFakeTimers({ now: PINNED_NOW, doNotFake: [...REAL_TIMER_APIS] });
    jest.clearAllMocks();
    scheduleMock.mockImplementation(async () => 'id');
    getAllScheduledMock.mockImplementation(async () => []);
    exactAlarmMock.mockResolvedValue(permission(true));
    resetSyncStateForTests();
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('delivers every alert as an alarm clock on Android once the reader opts in', async () => {
    await withPlatform('android', () =>
      syncPrayerNotifications(STOCKHOLM, withNotifications({ alarmClock: true, lastThird: true })),
    );
    expect(delivered().length).toBeGreaterThan(0);
    // ALL of them: the system's next-alarm display follows the earliest pending alarm
    // clock, so a subset would carry the full cost and protect only some alerts.
    expect(delivered().every((c) => c.trigger.delivery === 'alarmClock')).toBe(true);
  });

  // REGRESSION GUARD: alarm-clock delivery takes over the phone's "next alarm" — the
  // lock-screen chip, the status icon, and the end of a Do Not Disturb schedule set to stop
  // at the next alarm. Nobody may get that without asking for it.
  it('never delivers as an alarm clock unless asked', async () => {
    await withPlatform('android', () => syncPrayerNotifications(STOCKHOLM, withNotifications({})));
    expect(delivered().length).toBeGreaterThan(0);
    expect(delivered().some((c) => c.trigger.delivery !== undefined)).toBe(false);
  });

  it('sends no delivery mode on iOS, which has no such distinction', async () => {
    await withPlatform('ios', () =>
      syncPrayerNotifications(STOCKHOLM, withNotifications({ alarmClock: true })),
    );
    expect(delivered().some((c) => 'delivery' in c.trigger)).toBe(false);
  });

  // REGRESSION GUARD: Android picks an alarm's delivery path when the alarm is SET. Granting
  // the exact-alarm permission later does not upgrade alarms already pending, so a grant
  // has to trigger a fresh schedule — otherwise every alert stays inexact until midnight,
  // when the date in the sync stamp finally changes.
  it('re-plans the alerts the moment exact alarms become allowed', async () => {
    const settings = withNotifications({});
    exactAlarmMock.mockResolvedValue(permission(false));
    await withPlatform('android', () => syncPrayerNotifications(STOCKHOLM, settings));
    scheduleMock.mockClear();

    exactAlarmMock.mockResolvedValue(permission(true));
    await withPlatform('android', () => syncPrayerNotifications(STOCKHOLM, settings));
    expect(scheduleMock.mock.calls.length).toBeGreaterThan(0);
  });

  // A read that fails (a headless wake-up, an old OS) must not count as a change, or every
  // background run would cancel and re-create the whole horizon.
  it('treats an unreadable exact-alarm state as unchanged', async () => {
    useNativeQueue();
    const settings = withNotifications({});
    await withPlatform('android', () => syncPrayerNotifications(STOCKHOLM, settings));
    scheduleMock.mockClear();

    exactAlarmMock.mockRejectedValueOnce(new Error('module unavailable'));
    await withPlatform('android', () => syncPrayerNotifications(STOCKHOLM, settings));
    expect(scheduleMock.mock.calls).toHaveLength(0);
  });

  it('threads every prayer alert together on iOS', async () => {
    await withPlatform('ios', () =>
      syncPrayerNotifications(STOCKHOLM, withNotifications({ lastThird: true })),
    );
    expect(delivered().length).toBeGreaterThan(0);
    expect(delivered().every((c) => c.content.threadIdentifier === 'prayer-times')).toBe(true);
  });

  // On Android the same field is a group key, and Expo then posts a summary notification of
  // its own above the group: an extra entry in the shade that nobody asked for.
  it('leaves Android ungrouped', async () => {
    await withPlatform('android', () => syncPrayerNotifications(STOCKHOLM, withNotifications({})));
    expect(delivered().some((c) => c.content.threadIdentifier !== undefined)).toBe(false);
  });
});

// A second tap in ordinary settings used to spend Android's next permission
// dialog immediately after the first-reading refusal.
it('keeps an askable refusal quiet for the remainder of its first visit', async () => {
  const now = Date.now();
  await storage.setItem('analytics:firstOpen:v1', JSON.stringify({ install_kind: 'new', setupStartedAt: now - 1000 }));
  await storage.setItem('remindersDeclined:v1', String(now));
  getPermissionsMock.mockResolvedValueOnce({ canAskAgain: true, granted: false, status: 'denied' } as Notifications.NotificationPermissionsStatus);
  try {
    await withPlatform('android', async () => {
      expect(await requestNotificationPermission('settings')).toBe('denied');
      expect(requestPermissionsMock).not.toHaveBeenCalled();
    });
  } finally {
    await storage.removeItem('analytics:firstOpen:v1');
    await storage.removeItem('remindersDeclined:v1');
  }
});
