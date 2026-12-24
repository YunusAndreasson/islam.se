// What Påminnelser promises, and what it stops promising.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';

import Notiser from '@/app/(settings)/notiser';
import { LocationProvider } from '@/lib/location/context';
import { nextAlertAt } from '@/lib/notifications';
import { formatTime } from '@/lib/prayer-times';
import { SettingsProvider } from '@/lib/settings/context';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { DEFAULT_SETTINGS, type NotificationSettings } from '@/lib/settings/types';

jest.mock('@/lib/settings/useSettingsClock', () => ({ useSettingsClock: jest.fn() }));

const KIRUNA = { name: 'Kiruna', latitude: 67.8558, longitude: 20.2253 };
const STOCKHOLM = { name: 'Stockholm', latitude: 59.3293, longitude: 18.0686 };
const NOW = new Date('2027-01-14T11:00:00Z');
const DEFAULTS = DEFAULT_SETTINGS.notifications;
const FIVE = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
const original = Object.getOwnPropertyDescriptor(Platform, 'OS')!;

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.mocked(useSettingsClock).mockReturnValue(NOW);
});
afterEach(() => {
  Object.defineProperty(Platform, 'OS', original);
  jest.restoreAllMocks();
});

async function open(notifications: Partial<NotificationSettings>, place = STOCKHOLM) {
  const settings = {
    ...DEFAULT_SETTINGS, locationMode: 'manual' as const, manualLocation: place,
    notifications: { ...DEFAULTS, enabled: true, ...notifications },
  };
  await AsyncStorage.setItem('prayerSettings:v1', JSON.stringify(settings));
  await render(<SettingsProvider><LocationProvider><Notiser /></LocationProvider></SettingsProvider>);
  await act(async () => {});
  return settings;
}

const every = (minutes: number) => ({ ...DEFAULTS.lead, fajr: minutes, dhuhr: minutes, asr: minutes, maghrib: minutes, isha: minutes });

describe('the next reminder', () => {
  it('gives the clock time as the reminder’s and names the prayer it is for', async () => {
    const settings = await open({ lead: every(10) });
    const next = nextAlertAt(STOCKHOLM, settings, NOW.getTime())!;
    const line = `Nästa påminnelse i dag ${formatTime(next.fireAt)}, för ʿAṣr`;
    expect(next.key).toBe('asr');
    expect(screen.getByText(line).props.accessibilityLiveRegion).toBe('polite');
  });

  it.each([[15, 'innan Fajr-tiden slutar'], [0, 'när Fajr-tiden slutar']] as const)(
    'says what a reminder %i minutes from sunrise is about', async (sunrise, words) => {
      const none = { fajr: false, dhuhr: false, asr: false, maghrib: false, isha: false };
      await open({ prayers: none, fajrWindowEnd: true, lead: { ...DEFAULTS.lead, sunrise } });
      expect(screen.getByText(new RegExp(`^Nästa påminnelse i morgon \\d\\d:\\d\\d, ${words}$`))).toBeTruthy();
    });

  it('is said aloud on iOS', async () => {
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
    await open({});
    expect(say).toHaveBeenLastCalledWith(expect.stringMatching(/^Nästa påminnelse i dag/), { queue: true });
  });

  it.each([
    ['the channel is off', () => jest.mocked(Notifications.getNotificationChannelAsync).mockResolvedValue(
      { id: 'x', importance: Notifications.AndroidImportance.NONE, groupId: null } as never)],
    ['its group is off', () => jest.mocked(Notifications.getNotificationChannelGroupAsync).mockResolvedValue(
      { id: 'prayers', isBlocked: true } as never)],
  ])('is not promised on Android while %s', async (_, block) => {
    const channel = jest.mocked(Notifications.getNotificationChannelAsync).getMockImplementation()!;
    const group = jest.mocked(Notifications.getNotificationChannelGroupAsync).getMockImplementation()!;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    block();
    try {
      await open({});
      expect(await screen.findByText('Påminnelser stoppas av telefonens inställningar.')).toBeTruthy();
      expect(screen.queryByText(/^Nästa påminnelse/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Öppna aviseringsinställningar' })).toBeTruthy();
      // Another sound is another channel, so the rows stay in the reader's hands.
      expect(screen.getByLabelText(/^Påminnelse för Fajr/).props.accessibilityState).toEqual({ checked: true, disabled: false });
    } finally {
      jest.mocked(Notifications.getNotificationChannelAsync).mockImplementation(channel);
      jest.mocked(Notifications.getNotificationChannelGroupAsync).mockImplementation(group);
    }
  });
});

describe('how far ahead the reminders reach', () => {
  const pending = () => jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([
    { identifier: 'a', content: { data: { source: 'prayer-times' } }, trigger: { type: 'date', value: Date.parse('2027-01-20T06:00:00Z') } },
  ] as never);
  afterEach(() => { jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([]); });

  it('is read from what iOS holds', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW.getTime());
    pending();
    await open({});
    expect(await screen.findByText(
      'Påminnelserna är inställda till och med 20 jan. och fylls på när du öppnar appen.')).toBeTruthy();
    expect(screen.getByText(/desto färre dagar framåt får de plats/)).toBeTruthy();
  });

  it('is left out on Android, where more reminders cost no days', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    pending();
    await open({});
    expect(screen.queryByText(/till och med/)).toBeNull();
    expect(screen.getByText('Fajr-tiden slutar vid soluppgången (Shurūq).')).toBeTruthy();
  });
});

describe('the five prayers', () => {
  it('lead with their names and repeat nothing the shared choice already says', async () => {
    await open({});
    for (const key of ['Fajr', 'Ẓuhr', 'ʿAṣr', 'Maghrib', 'ʿIshāʾ']) {
      expect(screen.getByRole('button', { name: key })).toBeTruthy();
    }
  });

  it('say what sets them apart, and only that', async () => {
    await open({ lead: { ...every(0), fajr: 30 } });
    expect(screen.getByRole('button', { name: 'Fajr, 30\u00a0min innan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Maghrib, Vid bönetid' })).toBeTruthy();
  });

  it('stand off while reminders are off, and come back as the reader left them', async () => {
    const prayers = { ...DEFAULTS.prayers, dhuhr: false };
    await open({ enabled: false, prayers, fajrWindowEnd: true });
    const off = screen.getAllByRole('switch', { name: /^Påminnelse/, checked: false, disabled: true });
    expect(off).toHaveLength(7);
    expect(StyleSheet.flatten(off[0]!.parent!.parent!.props.style).opacity).toBe(0.5);
    expect(JSON.parse((await AsyncStorage.getItem('prayerSettings:v1'))!).notifications.prayers).toEqual(prayers);

    await screen.unmount();
    await open({ prayers, fajrWindowEnd: true });
    expect(screen.getAllByRole('switch', { name: /^Påminnelse för/, checked: true, disabled: false })).toHaveLength(4);
    expect(screen.getByRole('switch', { name: 'Påminnelse om att Fajr-tiden slutar', checked: true })).toBeTruthy();
  });
});

it('says so when no prayer time can be worked out', async () => {
  jest.mocked(useSettingsClock).mockReturnValue(new Date('2027-06-20T19:00:00Z'));
  const only = Object.fromEntries(FIVE.map((key) => [key, key === 'isha'])) as NotificationSettings['prayers'];
  await AsyncStorage.setItem('prayerSettings:v1', JSON.stringify({
    ...DEFAULT_SETTINGS, polarCircleResolution: 'unresolved', locationMode: 'manual', manualLocation: KIRUNA,
    notifications: { ...DEFAULTS, enabled: true, prayers: only },
  }));
  await render(<SettingsProvider><LocationProvider><Notiser /></LocationProvider></SettingsProvider>);
  expect(await screen.findByText('Ingen bönetid går att räkna ut för det närmaste dygnet.')).toBeTruthy();
});
