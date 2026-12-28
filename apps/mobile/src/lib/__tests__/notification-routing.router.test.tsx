// What a tapped alert does to the real navigation stack. The unit tests beside this mock the
// router, and one of them once claimed that the map was never stacked on itself while it was.
import { afterEach, expect, it, jest } from '@jest/globals';
import * as Notifications from 'expo-notifications';
import { act } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Text } from 'react-native';

import type * as RouterModule from 'expo-router';
import type * as RouterTesting from 'expo-router/testing-library';
import { subscribeNotificationRouting } from '@/lib/notification-routing';

jest.mock('expo-router', () => jest.requireActual('expo-router'));
const { router, Stack, useFocusEffect, useLocalSearchParams, useRouter } = jest.requireActual<typeof RouterModule>('expo-router');
const { renderRouter } = jest.requireActual<typeof RouterTesting>('expo-router/testing-library');

// The real navigator, rendered on a busy machine: the default 5 s was not always enough.
jest.setTimeout(30_000);

let maps = 0;
let opened: string[] = [];
/** The map's side of the contract: act on the shortcut, then clear it (openWidgetShortcut). */
function MapScreen() {
  const { shortcut } = useLocalSearchParams<{ shortcut?: string }>();
  useEffect(() => { maps++; return () => { maps--; }; }, []);
  useEffect(() => {
    if (!shortcut) return;
    opened.push(shortcut);
    router.setParams({ shortcut: undefined });
    if (shortcut === 'qibla') router.push('/qibla');
  }, [shortcut]);
  return <Text>map</Text>;
}

let openGate: () => void;
/** The launch gate, held until the test lets the storage read land (src/app/index.tsx). */
function Gate() {
  const { shortcut } = useLocalSearchParams<{ shortcut?: string }>();
  const { dismissTo } = useRouter();
  useFocusEffect(() => {
    openGate = () => dismissTo(shortcut ? { pathname: '/bonetider', params: { shortcut } } : '/bonetider');
  });
  return null;
}

const page = (name: string) => function Page() { return <Text>{name}</Text>; };
/** Subscribed from the root layout, as the app does it. */
function Layout() {
  useEffect(() => subscribeNotificationRouting(), []);
  return (
    <Stack>
      <Stack.Screen name="qibla" options={{ presentation: 'modal' }} />
      <Stack.Screen name="(settings)" options={{ presentation: 'modal' }} />
    </Stack>
  );
}
const routes = {
  _layout: { unstable_settings: { anchor: 'bonetider' }, default: Layout },
  index: Gate,
  bonetider: MapScreen,
  qibla: page('qibla'),
  '(settings)/_layout': function Settings() { return <Stack />; },
  '(settings)/installningar': page('installningar'),
  '(settings)/notiser': page('notiser'),
};

const response = (id: string, actionIdentifier: string) => ({
  actionIdentifier, notification: { request: { identifier: id, content: { data: { key: 'asr', source: 'prayer-times' } } } },
}) as unknown as Notifications.NotificationResponse;

const listener = jest.mocked(Notifications.addNotificationResponseReceivedListener);
let taps = 0;
/** An alert tapped while the app is running. */
const tap = (action = Notifications.DEFAULT_ACTION_IDENTIFIER) =>
  act(async () => { listener.mock.calls.at(-1)![0](response('warm-' + ++taps, action)); });

async function open(initialUrl: string) {
  maps = 0;
  opened = [];
  const screen = await renderRouter(routes, { initialUrl });
  const stack = () => screen.getRouterState()?.routes[0]?.state?.routes.map((route) => route.name) ??
    screen.getRouterState()?.routes.map((route) => route.name);
  return { screen, stack };
}

afterEach(() => { jest.mocked(Notifications.getLastNotificationResponse).mockReturnValue(null); });

it('returns to the one map over any open sheet, every time', async () => {
  const { screen, stack } = await open('/bonetider');
  await act(async () => { router.navigate('/installningar'); });
  await act(async () => { router.push('/notiser'); });
  await tap();
  expect(screen.getPathname()).toBe('/bonetider');
  expect(stack()).toEqual(['bonetider']);
  await act(async () => { router.navigate('/qibla'); });
  await tap();
  expect(stack()).toEqual(['bonetider']);
  expect(maps).toBe(1);
  // The map hears every tap, also one with the same parameters while it is already on screen.
  await tap();
  await tap();
  expect(opened).toEqual(['times', 'times', 'times', 'times']);
  expect(stack()).toEqual(['bonetider']);
  expect(maps).toBe(1);
});

it('opens Qibla over that map from the button', async () => {
  const { screen, stack } = await open('/bonetider');
  await act(async () => { router.navigate('/installningar'); });
  await tap('open-qibla');
  expect(screen.getPathname()).toBe('/qibla');
  expect(stack()).toEqual(['bonetider', 'qibla']);
  expect(maps).toBe(1);
});

it.each([
  ['open-qibla', '/qibla', ['bonetider', 'qibla'], ['qibla']],
  [Notifications.DEFAULT_ACTION_IDENTIFIER, '/bonetider', ['bonetider'], []],
])('waits for the launch gate when %s started the app', async (action, path, routesAfter, shortcuts) => {
  jest.mocked(Notifications.getLastNotificationResponse).mockReturnValue(response('cold-' + action, action));
  const { screen, stack } = await open('/');
  // renderRouter fakes the timers.
  await act(async () => { jest.runOnlyPendingTimers(); });
  expect(screen.getPathname()).toBe('/');
  await act(async () => { openGate(); });
  expect(screen.getPathname()).toBe(path);
  expect(stack()).toEqual(routesAfter);
  expect(opened).toEqual(shortcuts);
  expect(maps).toBe(1);
});
