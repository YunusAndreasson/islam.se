import { beforeEach, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SettingsProvider } from '@/lib/settings/context';
import { loadSettings, saveSettings } from '@/lib/settings/store';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { formatTime } from '@/lib/prayer-times';
import { alarmKit, alarmPlan, upcomingFajr, useAlarmStatus } from '@/lib/fajr-alarm';
import { FajrAlarmScreen } from './FajrAlarmScreen';

jest.mock('@/lib/location/context', () => ({
  useLocation: () => ({ coords: { latitude: 59.33, longitude: 18.06 }, label: 'Stockholm', locationReady: true }),
}));
jest.mock('@/lib/settings/useSettingsClock', () => ({
  useSettingsClock: () => new Date('2031-12-13T21:00:00Z'),
}));
jest.mock('@/lib/fajr-alarm', () => ({
  ...jest.requireActual<typeof import('@/lib/fajr-alarm')>('@/lib/fajr-alarm'),
  useAlarmStatus: jest.fn(),
  alarmKit: { authorize: jest.fn(async () => true) },
}));

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(useAlarmStatus).mockReturnValue({ permission: 'unknown', issue: null, confirmed: [], active: false });
  await saveSettings(DEFAULT_SETTINGS);
});

it('requests alarm permission only on activation and retains a five minute lead', async () => {
  await render(<SettingsProvider><FajrAlarmScreen /></SettingsProvider>);
  await fireEvent(screen.getByRole('adjustable', { name: /^Väck mig/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(alarmKit?.authorize).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('switch', { name: 'Varje dag' }));
  expect(alarmKit?.authorize).toHaveBeenCalledTimes(1);
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual({ daily: true, lead: 5, exception: null }));
  expect((await loadSettings()).notifications.enabled).toBe(false);
  expect(screen.getByText('Larmet är inte bekräftat')).toBeTruthy();
});

it('sets and removes only tomorrow’s alarm from the dock', async () => {
  await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  await fireEvent.press(screen.getByText('Väck mig till Fajr'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm.exception).toEqual({ day: '2031-12-14', lead: 0 }));
  await fireEvent.press(screen.getByText('Ta bort larm'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual(DEFAULT_SETTINGS.fajrAlarm));
});

it('changes, skips and restores one morning while retaining the daily lead', async () => {
  const fajrAlarm = { daily: true, lead: 10, exception: null };
  await saveSettings({ ...DEFAULT_SETTINGS, fajrAlarm });
  await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  await fireEvent(screen.getByRole('adjustable', { name: /^Väck mig/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  await fireEvent.press(screen.getByText('Ändra bara denna gång'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm.exception?.lead).toBe(15));
  await fireEvent.press(screen.getByText('Hoppa över nästa larm'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm.exception?.lead).toBeNull());
  await fireEvent.press(screen.getByText('Återställ larm'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual(fajrAlarm));
});

it('confirms a skip only after iOS verifies the requested change', async () => {
  const fajrAlarm = { daily: true, lead: 10, exception: { day: '2031-12-14', lead: null } };
  await saveSettings({ ...DEFAULT_SETTINGS, fajrAlarm });
  const status = { permission: 'authorized' as const, confirmed: [], active: false, issue: null };
  const hook = jest.mocked(useAlarmStatus);
  hook.mockReturnValue(status);
  const view = await render(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(screen.getByText('Kontrollerar larmet …')).toBeTruthy();
  const verifiedFor = JSON.stringify(fajrAlarm);
  hook.mockReturnValue({ ...status, verifiedFor, issue: 'failed', remaining: [Date.parse('2031-12-14T05:10:00Z')] });
  await view.rerender(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(screen.queryByText('Nästa larm har hoppats över')).toBeNull();
  expect(screen.getByText(/kan fortfarande ringa.*06:10/)).toBeTruthy();
  hook.mockReturnValue({ ...status, verifiedFor });
  await view.rerender(<SettingsProvider><FajrAlarmScreen once /></SettingsProvider>);
  expect(screen.getByText('Nästa larm har hoppats över')).toBeTruthy();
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
  await fireEvent(screen.getByRole('adjustable', { name: /^Väck mig/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(screen.getByText(/^Förhandsvisning · Fajr /)).toBeTruthy();
  expect(screen.getByText(formatTime(new Date(wake - 5 * 60000)))).toBeTruthy();
  expect(screen.getByText(/^Nästa larm · /)).toHaveTextContent(new RegExp(formatTime(new Date(wake)) + '$'));
  expect(screen.queryByText('Larm inställt')).toBeNull();
  expect((await loadSettings()).fajrAlarm).toEqual(fajrAlarm);
  await fireEvent(screen.getByRole('adjustable', { name: /^Väck mig/ }), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
  expect(screen.getByText('Larm inställt')).toBeTruthy();
  expect(screen.queryByText('Ändra bara denna gång')).toBeNull();
});

it('makes it clear that saving a lead while daily alarms are off does not enable them', async () => {
  await render(<SettingsProvider><FajrAlarmScreen /></SettingsProvider>);
  await fireEvent(screen.getByRole('adjustable', { name: /^Väck mig/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  await fireEvent.press(screen.getByRole('button', { name: 'Spara tid utan att aktivera' }));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual({ daily: false, lead: 5, exception: null }));
  expect(alarmKit?.authorize).not.toHaveBeenCalled();
  expect(screen.getByText('Inget larm inställt')).toBeTruthy();
});

it('offers a daily wake-up in setup without requiring reminders or authorizing on mount', async () => {
  const next = jest.fn();
  await render(<SettingsProvider><FajrAlarmScreen onContinue={next} /></SettingsProvider>);
  expect(alarmKit?.authorize).not.toHaveBeenCalled();
  await fireEvent(screen.getByRole('adjustable', { name: /^Väck mig/ }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  await fireEvent.press(screen.getByLabelText('Aktivera Fajr-larm'));
  await waitFor(async () => expect((await loadSettings()).fajrAlarm).toEqual({ daily: true, lead: 5, exception: null }));
  expect(alarmKit?.authorize).toHaveBeenCalledTimes(1);
  expect((await loadSettings()).notifications.enabled).toBe(false);
  expect(screen.getByText('Larmet är inte bekräftat')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Visa dagens bönetider'));
  expect(next).toHaveBeenCalledTimes(1);
});
