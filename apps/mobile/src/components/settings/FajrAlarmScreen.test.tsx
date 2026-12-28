import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo, Linking } from 'react-native';
import { SettingsProvider } from '@/lib/settings/context';
import { loadSettings, saveSettings } from '@/lib/settings/store';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { formatTime } from '@/lib/prayer-times';
import { alarmKit, alarmPlan, upcomingFajr, useAlarmStatus } from '@/lib/fajr-alarm';
import { useSettingsClock } from '@/lib/settings/useSettingsClock';
import { FajrAlarmScreen } from './FajrAlarmScreen';

jest.mock('@/lib/location/context', () => ({
  useLocation: () => ({ coords: { latitude: 59.33, longitude: 18.06 }, label: 'Stockholm', locationReady: true }),
}));
jest.mock('@/lib/settings/useSettingsClock', () => ({
  useSettingsClock: jest.fn(),
}));
jest.mock('@/lib/fajr-alarm', () => ({
  ...jest.requireActual<typeof import('@/lib/fajr-alarm')>('@/lib/fajr-alarm'),
  useAlarmStatus: jest.fn(),
  alarmKit: { authorize: jest.fn(async () => true) },
}));

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(useSettingsClock).mockReturnValue(new Date('2031-12-13T21:00:00Z'));
  jest.mocked(useAlarmStatus).mockReturnValue({ permission: 'unknown', issue: null, confirmed: [], active: false });
  await saveSettings(DEFAULT_SETTINGS);
});

it('requests alarm permission only on activation and retains a five minute lead', async () => {
  await render(<SettingsProvider><FajrAlarmScreen /></SettingsProvider>);
  await fireEvent(screen.getByRole('adjustable', { name: /^Väckning/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(alarmKit?.authorize).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('switch', { name: 'Varje dag' }));
  expect(alarmKit?.authorize).toHaveBeenCalledTimes(1);
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual({ daily: true, lead: 5, exception: null }));
  expect((await loadSettings()).notifications.enabled).toBe(false);
  expect(screen.getByText('Osäkert om larmet ringer')).toBeTruthy();
});

it('sets and removes only tomorrow’s alarm from the dock', async () => {
  await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  await fireEvent.press(screen.getByText('Ställ in larm'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm.exception).toEqual({ day: '2031-12-14', lead: 0 }));
  await fireEvent.press(screen.getByText('Ta bort larm'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual(DEFAULT_SETTINGS.fajrAlarm));
});

it('changes, skips and restores one morning while retaining the daily lead', async () => {
  const fajrAlarm = { daily: true, lead: 10, exception: null };
  await saveSettings({ ...DEFAULT_SETTINGS, fajrAlarm });
  await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  await fireEvent(screen.getByRole('adjustable', { name: /^Väckning/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  await fireEvent.press(screen.getByText('Spara bara den här gången'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm.exception?.lead).toBe(15));
  await fireEvent.press(screen.getByText('Hoppa över nästa larm'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm.exception?.lead).toBeNull());
  await fireEvent.press(screen.getByText('Låt nästa larm ringa'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual(fajrAlarm));
});

it('confirms a skip only after iOS verifies the requested change', async () => {
  const fajrAlarm = { daily: true, lead: 10, exception: { day: '2031-12-14', lead: null } };
  await saveSettings({ ...DEFAULT_SETTINGS, fajrAlarm });
  const status = { permission: 'authorized' as const, confirmed: [], active: false, issue: null };
  const hook = jest.mocked(useAlarmStatus);
  hook.mockReturnValue(status);
  const view = await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(screen.getByText('Kontrollerar larmet…')).toBeTruthy();
  const verifiedFor = JSON.stringify(fajrAlarm);
  hook.mockReturnValue({ ...status, verifiedFor, issue: 'failed', remaining: [Date.parse('2031-12-14T05:10:00Z')] });
  await view.rerender(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(screen.queryByText('Nästa larm hoppas över')).toBeNull();
  expect(screen.getByText(/kan fortfarande ringa.*06:10/)).toBeTruthy();
  hook.mockReturnValue({ ...status, verifiedFor });
  await view.rerender(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(screen.getByText('Nästa larm hoppas över')).toBeTruthy();
});

it('warns when cancellation cannot be checked and offers a retry', async () => {
  jest.mocked(useAlarmStatus).mockReturnValue({ permission: 'unknown', confirmed: [], active: false, issue: 'unknown' });
  await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(screen.getByText(/kan fortfarande ringa/)).toBeTruthy();
  expect(screen.getByText('Försök igen')).toBeTruthy();
  expect(screen.queryByText('Inget larm inställt')).toBeNull();
});

it('distinguishes a one-time preview from the confirmed wake time', async () => {
  const fajrAlarm = { daily: true, lead: 0, exception: null };
  const settings = { ...DEFAULT_SETTINGS, fajrAlarm };
  await saveSettings(settings);
  const now = Date.parse('2031-12-13T21:00:00Z');
  const days = upcomingFajr({ latitude: 59.33, longitude: 18.06 }, settings, now);
  const confirmed = alarmPlan(days, fajrAlarm, now);
  const wake = confirmed[0]!.at;
  jest.mocked(useAlarmStatus).mockReturnValue({
    permission: 'authorized', issue: null, confirmed, active: false, verifiedFor: JSON.stringify(fajrAlarm),
  });
  await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(await screen.findByText('Larm inställt')).toBeTruthy();
  await fireEvent(screen.getByRole('adjustable', { name: /^Väckning/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(screen.getByText(/^Förhandsvisning · Fajr /)).toBeTruthy();
  expect(screen.getByText(formatTime(new Date(wake - 5 * 60000)))).toBeTruthy();
  expect(screen.getByText(/^Nästa larm · /)).toHaveTextContent(new RegExp(formatTime(new Date(wake)) + '$'));
  expect(screen.queryByText('Larm inställt')).toBeNull();
  expect((await loadSettings()).fajrAlarm).toEqual(fajrAlarm);
  await fireEvent(screen.getByRole('adjustable', { name: /^Väckning/ }), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
  expect(screen.getByText('Larm inställt')).toBeTruthy();
  expect(screen.queryByText('Spara bara den här gången')).toBeNull();
});

it('makes it clear that saving a lead while daily alarms are off does not enable them', async () => {
  await render(<SettingsProvider><FajrAlarmScreen /></SettingsProvider>);
  await fireEvent(screen.getByRole('adjustable', { name: /^Väckning/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  await fireEvent.press(screen.getByRole('button', { name: 'Spara tiden, larmet är av' }));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual({ daily: false, lead: 5, exception: null }));
  expect(alarmKit?.authorize).not.toHaveBeenCalled();
  expect(screen.getByText('Inget larm inställt')).toBeTruthy();
});

const STOCKHOLM = { latitude: 59.33, longitude: 18.06 };
/** A daily alarm iOS has confirmed for every day it was given, seen at `at`. */
async function openConfirmed(at: string, days: number, patch: Partial<typeof DEFAULT_SETTINGS> = {}) {
  const now = new Date(at);
  const fajrAlarm = { daily: true, lead: 0, exception: null };
  const settings = { ...DEFAULT_SETTINGS, ...patch, fajrAlarm };
  await saveSettings(settings);
  jest.mocked(useSettingsClock).mockReturnValue(now);
  const confirmed = alarmPlan(upcomingFajr(STOCKHOLM, settings, now.getTime()), fajrAlarm, now.getTime()).slice(0, days);
  jest.mocked(useAlarmStatus).mockReturnValue({
    permission: 'authorized', issue: null, confirmed, active: false, verifiedFor: JSON.stringify(fajrAlarm),
  });
  await render(<SettingsProvider><FajrAlarmScreen /></SettingsProvider>);
  await screen.findByText('Larm inställt');
}

it('says how far ahead the alarms reach and what time they are heading for', async () => {
  await openConfirmed('2027-02-08T20:00:00Z', 30);
  // One full stop, though the short month carries its own.
  expect(screen.getByText('Larmen är inställda till och med 9 mars, då kl. 04:34, och fylls på när du öppnar appen.')).toBeTruthy();
});

it('leaves the last time out while it is the time already shown', async () => {
  await openConfirmed('2027-01-20T20:00:00Z', 2);
  expect(screen.getByText('Larmen är inställda till och med 22 jan. och fylls på när du öppnar appen.')).toBeTruthy();
});

describe('an alarm at Fajr in Ramaḍān', () => {
  const hint = /^Fastan börjar vid Fajr/;
  it('says that it leaves no time for suḥūr, until it rings earlier', async () => {
    await openConfirmed('2027-02-07T19:00:00Z', 3);
    expect(screen.getByText(hint)).toBeTruthy();
    await fireEvent(screen.getByRole('adjustable', { name: /^Väckning/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(screen.queryByText(hint)).toBeNull();
  });

  it('follows the reader’s own Hijri date', async () => {
    await openConfirmed('2027-02-06T19:00:00Z', 3);
    expect(screen.queryByText(hint)).toBeNull();
    await screen.unmount();
    await openConfirmed('2027-02-06T19:00:00Z', 3, { hijriOffset: 1 });
    expect(screen.getByText(hint)).toBeTruthy();
  });
});

it('says the state aloud on iOS, and opens the phone’s settings when alarms are not allowed', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
  const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  jest.mocked(useAlarmStatus).mockReturnValue({ permission: 'denied', issue: null, confirmed: [], active: false });
  await render(<SettingsProvider><FajrAlarmScreen /></SettingsProvider>);
  expect(screen.getByText('Appen får inte ställa larm.').props.accessibilityLiveRegion).toBe('polite');
  expect(say).toHaveBeenCalledWith('Appen får inte ställa larm.', { queue: true });
  await fireEvent.press(screen.getByText('Öppna telefonens inställningar'));
  expect(open).toHaveBeenCalledTimes(1);
});

it('opens the next alarm once however quickly it is tapped', async () => {
  await render(<SettingsProvider><FajrAlarmScreen /></SettingsProvider>);
  await fireEvent.press(screen.getByLabelText(/^Nästa Fajr/));
  expect(router.navigate).toHaveBeenCalledWith('/fajr-larm');
});

it('closes the one-time sheet from the shared header, with the scroll view as its outermost view', async () => {
  await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(screen.getByRole('header', { name: 'Nästa Fajr' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Stäng' }));
  expect(router.back).toHaveBeenCalledTimes(1);
  // react-native-screens sizes a fitted sheet from a scroll view with nothing around it.
  expect(screen.root?.type).toBe('RCTScrollView');
});
