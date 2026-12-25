import { beforeEach, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { requestNotificationPermission, syncPrayerNotifications } from '@/lib/notifications';
import { readReminderTrouble, type ReminderTrouble } from '@/lib/reminder-trouble';
import { openNotificationSettings } from '@/lib/system-settings';
import { ReminderTroubleHint } from './ReminderTroubleHint';

jest.mock('@/lib/notifications', () => ({
  requestNotificationPermission: jest.fn(), syncPrayerNotifications: jest.fn(async () => true),
}));
jest.mock('@/lib/reminder-trouble', () => ({ readReminderTrouble: jest.fn() }));
jest.mock('@/lib/system-settings', () => ({
  ...jest.requireActual<typeof import('@/lib/system-settings')>('@/lib/system-settings'),
  openNotificationSettings: jest.fn(),
}));

jest.mock('@/lib/location/context', () => ({ useLocation: () => ({ coords: { latitude: 59.33, longitude: 18.07 } }) }));
jest.mock('@/lib/settings/context', () => ({ useSettings: () => ({ settings: {} }), useOptionalSettings: () => null }));

const appState = jest.spyOn(AppState, 'addEventListener');
const sync = jest.mocked(syncPrayerNotifications);
beforeEach(() => { jest.clearAllMocks(); });

async function show(trouble: ReminderTrouble) {
  const onClose = jest.fn();
  await render(<ReminderTroubleHint trouble={trouble} top={0} onClose={onClose} />);
  return onClose;
}
async function comeBack() {
  await act(async () => { for (const [, listener] of appState.mock.calls) (listener as (state: AppStateStatus) => void)('active'); });
}

it('leads to the phone settings, and is over once the reminders are let through', async () => {
  const onClose = await show('blocked');
  screen.getByText('Notiser är avstängda för islam.se.');
  await fireEvent.press(screen.getByText('Öppna telefonens inställningar'));
  expect(openNotificationSettings).toHaveBeenCalled();
  jest.mocked(readReminderTrouble).mockResolvedValue('blocked');
  await comeBack();
  expect(onClose).not.toHaveBeenCalled();
  jest.mocked(readReminderTrouble).mockResolvedValue(null);
  await comeBack();
  expect(onClose).toHaveBeenCalled();
});

it('asks a phone that has never been asked, and sets the reminders on a yes', async () => {
  const onClose = await show('unasked');
  jest.mocked(requestNotificationPermission).mockResolvedValueOnce('denied');
  await fireEvent.press(screen.getByText('Tillåt notiser'));
  expect(onClose).not.toHaveBeenCalled();
  screen.getByText('Öppna telefonens inställningar');
  await screen.unmount();

  const closed = await show('unasked');
  jest.mocked(requestNotificationPermission).mockResolvedValueOnce('granted');
  await fireEvent.press(screen.getByText('Tillåt notiser'));
  expect(sync).toHaveBeenCalledTimes(1);
  expect(closed).toHaveBeenCalled();
});

it('tries again, and says so when that fails too', async () => {
  const onClose = await show('failed');
  sync.mockResolvedValueOnce(false);
  await fireEvent.press(screen.getByText('Försök igen'));
  screen.getByText('Det gick inte nu heller. Prova att starta om telefonen.');
  expect(onClose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Försök igen'));
  expect(onClose).toHaveBeenCalled();
});
