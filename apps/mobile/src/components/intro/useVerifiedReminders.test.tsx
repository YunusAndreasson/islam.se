// What counts as a reminder the phone will not deliver, and what only looks like one.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { renderHook, waitFor } from '@testing-library/react-native';

import type { NextAlert } from '@/lib/notifications';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';

import { useVerifiedReminders } from './useVerifiedReminders';

const NOW = Date.UTC(2026, 11, 20, 15, 0);
const HOUR = 3_600_000;
const alert = (key: NextAlert['key'], hours: number): NextAlert => {
  const at = new Date(NOW + hours * HOUR);
  return { key, at, fireAt: at };
};
/** The five the reader chose, as the timetable has them. */
const mockChosen = [alert('isha', 1), alert('fajr', 16), alert('dhuhr', 20), alert('asr', 21), alert('maghrib', 23)];

const mockSettings = { ...DEFAULT_SETTINGS, notifications: { ...DEFAULT_SETTINGS.notifications, enabled: true } };
const mockCoords = { latitude: 59.33, longitude: 18.07 };
let mockHeld: NextAlert[] = [];
let mockAlarms: { at: number }[] = [];

jest.mock('@/lib/location/context', () => ({ useLocation: () => ({ coords: mockCoords, source: 'manual' }) }));
jest.mock('@/lib/settings/context', () => ({ useSettings: () => ({ settings: mockSettings, settingsReady: true }) }));
jest.mock('@/lib/device-zone', () => ({ useDeviceClockRevision: () => 0 }));
jest.mock('@/lib/analytics/return-setup', () => ({ notifyScheduleVerified: jest.fn() }));
jest.mock('@/lib/fajr-alarm', () => ({ useAlarmStatus: () => ({ confirmed: mockAlarms }) }));
jest.mock('@/lib/notifications', () => ({
  getExactAlarmState: async () => 'granted',
  upcomingPrayerAlerts: () => mockChosen,
  verifyPrayerSchedule: async () => ({ auth: 'full', pending: 'some', alerts: mockHeld }),
}));

async function read() {
  const hook = await renderHook(() => useVerifiedReminders(true, NOW, true));
  await waitFor(() => expect(hook.result.current.checking).toBe(false));
  return hook.result.current;
}

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  mockHeld = mockChosen;
  mockAlarms = [];
});

describe('useVerifiedReminders', () => {
  it('finds nothing missing when the phone holds every chosen prayer', async () => {
    const evidence = await read();
    expect(evidence.first?.key).toBe('isha');
    expect(evidence.missing).toBe(false);
  });

  it('says so when a chosen prayer has no alert', async () => {
    mockHeld = mockChosen.filter(a => a.key !== 'asr');
    expect((await read()).missing).toBe(true);
  });

  // The scheduler leaves Fajr's notification out when a Fajr alarm rings at the same minute.
  // An existing reader with an alarm was told that not all reminders could be confirmed.
  it('counts Fajr as covered by a confirmed alarm at the same minute', async () => {
    mockHeld = mockChosen.filter(a => a.key !== 'fajr');
    mockAlarms = [{ at: NOW + 16 * HOUR }];
    expect((await read()).missing).toBe(false);
  });

  it('still misses Fajr when the alarm rings at another time', async () => {
    mockHeld = mockChosen.filter(a => a.key !== 'fajr');
    mockAlarms = [{ at: NOW + 15.5 * HOUR }];
    expect((await read()).missing).toBe(true);
  });
});
