import * as Sentry from '@sentry/react-native';
import { useCalendars } from 'expo-localization';
import { NavigationBar } from 'expo-navigation-bar';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState, Platform, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';

import { ErrorScreen } from '@/components/ui/ErrorScreen';
import { useReporting } from '@/lib/reporting';
import { useReturnSetup } from '@/lib/analytics/useReturnSetup';
import { useAppAnalytics } from '@/lib/analytics/useAppAnalytics';
import { useScreenViews } from '@/lib/analytics/useScreenViews';
import { updateDeviceClock, useDeviceClockRevision } from '@/lib/device-zone';
import { alarmKit, prayerDay } from '@/lib/fajr-alarm';
import { zonePrayerDate } from '@/lib/zone-time';
import { IntroProvider } from '@/lib/intro-context';
import { useLocation, LocationProvider } from '@/lib/location/context';
import { subscribeNotificationRouting } from '@/lib/notification-routing';
import { registerNotificationRefresh } from '@/lib/notification-refresh';
import { syncPrayerNotifications } from '@/lib/notifications';
import { useRemindersFailed } from '@/lib/reminder-failure';
import type { LatLng } from '@/lib/prayer-times';
import { notificationSignature, widgetSignature } from '@/lib/settings/compute-signature';
import { SettingsProvider, useSettings } from '@/lib/settings/context';
import { WeatherProvider } from '@/lib/weather/useWeather';
import type { PrayerSettings } from '@/lib/settings/types';
// Imported for its module-scope side effect as well as the component: the splash must be
// pinned before the first render, so this import has to land before RootLayout runs. See
// @/lib/splash for what the gate waits for and, more importantly, what it refuses to.
import { SplashGate } from '@/lib/splash';
import { useSentryBreadcrumbs } from '@/lib/useSentryBreadcrumbs';
import { PrayerShortcutRouting } from '@/widget/PrayerShortcutRouting';
import { usePrayerActivitySync } from '@/widget/usePrayerActivitySync';
import { reloadPrayerWidget, syncPrayerWidget } from '@/widget/sync';
import { useActiveScheme, useColors } from '@/theme/useColors';

// expo-router renders this as the app-wide crash boundary (it wraps the root
// segment in <Try> when a route exports `ErrorBoundary`), with the themed screen as
// the fallback so it speaks the app's visual language.
//
// ⚠️ AN ERROR A BOUNDARY CATCHES NEVER REACHES SENTRY ON ITS OWN — catching it is the
// boundary's whole job, so the global handler never sees it. Sentry's wrapper reports it,
// once per error object. Route params and the concrete path ride along only with
// sendDefaultPii, which @/lib/sentry keeps off: a route here can carry coordinates.
export const ErrorBoundary = Sentry.wrapExpoRouterErrorBoundary(ErrorScreen);
export const unstable_settings = { anchor: 'bonetider' };

function CalendarObserver() {
  const calendars = useCalendars();
  const previous = useRef(calendars);
  useEffect(() => {
    updateDeviceClock(previous.current !== calendars);
    previous.current = calendars;
  }, [calendars]);
  return null;
}

// Both system bars, and the window behind them, follow the APP's active scheme rather than
// the OS's. Mounted inside the SettingsProvider so the user's Utseende override
// (Inställningar → Visning) is honoured: locking the app to "Mörkt" while the phone is in
// light mode also flips the status bar to light glyphs, so they read over the dark basemap.
// The Bönetider screen mounts its own <StatusBar> on top — this is the fallback for every
// other screen.
//
// ⚠️ THE NAVIGATION BAR WAS THE HALF THAT WAS MISSING. Android is edge-to-edge (see
// android/app/src/main/res/values/styles.xml, which makes both bars transparent), so the
// map is drawn UNDER the gesture bar and the three-button row. Their tint was left to the
// OS, which knows only the phone's theme — so the exact case the status bar was already
// handling, an app locked to a scheme the phone is not in, left dark buttons sitting on the
// dark basemap.
//
// ⚠️ `style` NAMES THE CONTENT, NOT THE BAR — the same convention as <StatusBar> one line
// below, and the opposite of what the prop name suggests. NavigationBarModule.kt is explicit
// about it: `val hasLightBackground = style == "dark" // dark content -> light background`.
// So the two lines below are deliberately the SAME expression; passing `scheme` straight
// through reads correct and inverts the thing this whole block exists to fix — dark glyphs
// on the dark basemap, which is exactly the state the app is locked into on a light phone.
//
// This cannot be checked on the Android 15 emulator: expo-navigation-bar's own docs note the
// call has no effect there, so the emulator shows Android's default and an inverted value
// looks perfectly fine. It needs a physical device.
//
// The declarative form is used rather than the imperative setter because it is a no-op
// component on iOS, so there is no platform branch to keep in step. It needs the plugin's
// `enforceContrast: false` (app.json) to have any effect — with contrast enforcement on,
// Android paints its own scrim behind the buttons and ignores the style.
function AppSystemBars() {
  const scheme = useActiveScheme();
  const c = useColors();

  // The window's own ground, below every React view, kept on the app's active palette so a
  // screen transition never reveals the OS default (white on Android) behind an incoming
  // page — and so it follows the reader's Utseende override rather than the phone's theme.
  //
  // ⚠️ THIS CANNOT COVER THE COLD-LAUNCH FRAME, whatever it looks like. An effect runs after
  // the first commit, so the window background is still the OS default for exactly the
  // frames before React paints. Nothing here can fix that — the mechanism for the launch
  // frame is the native splash, which app.json already themes on both schemes, and which
  // lib/splash holds up until the real screen is ready to draw. If a launch flash ever does
  // appear, it is a splash problem, not this one.
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.paper).catch(() => undefined);
  }, [c.paper]);

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} animated />
      <NavigationBar style={scheme === 'dark' ? 'light' : 'dark'} />
    </>
  );
}

/**
 * The shape both background syncs below share: run once settings have hydrated, then
 * again on every return to the foreground — the notification window and the widget
 * timeline are both rolling and need re-seeding, and iOS only lets the app start a Live
 * Activity while foregrounded.
 *
 * `sync` is invoked through a React 19.2 Effect Event, so this re-registers only when
 * `key` changes. `key` is a SIGNATURE of the inputs this particular consumer cares about,
 * so a cosmetic settings change can't trigger a cancel-and-reschedule of 180 notifications,
 * while the Effect Event always sees the latest committed settings and callback.
 */
function useForegroundSync(key: string, ready: boolean, sync: (settings: PrayerSettings, resumed: boolean) => void): void {
  const { settings, settingsReady } = useSettings();
  // Folded in for every consumer rather than left to each caller: both the notification
  // window and the widget timeline are cut into DAYS, and which instants those days start
  // at is the zone's answer. A reader who lands in another country has a stale schedule
  // for the same reason a reader who changes calculation method does.
  const clockRevision = useDeviceClockRevision();
  const runSync = useEffectEvent((resumed: boolean) => {
    sync(settings, resumed);
  });

  useEffect(() => {
    if (!settingsReady || !ready) return;
    runSync(false);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') runSync(true);
    });
    return () => sub.remove();
    // `key` is not read in the body — it IS the dependency, standing in for the
    // settings and coordinates the caller folded into it. Effect Events are deliberately
    // non-reactive and must not be listed as dependencies.
  }, [settingsReady, ready, key, clockRevision]);
}

/** A coordinate as a signature fragment. Full precision: any real move should re-sync,
 *  and the sync's own stamp (see syncPrayerNotifications) does the coarse debouncing. */
const coordKey = (c: LatLng): string => `${c.latitude},${c.longitude}`;

// Keeps the scheduled prayer notifications in step with the user's settings and
// location, and refreshes them whenever the app returns to the foreground (so the
// rolling multi-day window keeps advancing). Renders nothing — it just reacts.
function NotificationSync() {
  const { coords, locationReady } = useLocation();
  const { settings, settingsReady, update } = useSettings();
  const alarm = settings.fajrAlarm;
  const ready = locationReady || (!settings.notifications.enabled && !alarm.daily && !alarm.exception);
  const refresh = useEffectEvent(() => {
    if (settingsReady && ready) void syncPrayerNotifications(coords, settings);
  });
  useEffect(() => {
    if (!alarmKit || (!alarm.daily && !alarm.exception)) return;
    let timer: ReturnType<typeof setTimeout>;
    const subscription = alarmKit.addListener('onAlarmsChanged', () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 500);
    });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [alarm]);
  useForegroundSync(`${notificationSignature(settings)}|${coordKey(coords)}|${JSON.stringify(alarm)}`, ready, (s) => {
    const once = s.fajrAlarm.exception;
    if (once && once.day < prayerDay(zonePrayerDate(Date.now(), -1))) {
      update({ fajrAlarm: { ...s.fajrAlarm, exception: null } });
      return;
    }
    void syncPrayerNotifications(coords, s);
  });
  // A schedule that could not be set gets one more try by itself. After that it is the reader's
  // (see ReminderTroubleHint and Påminnelser) or the next return to the app.
  const failed = useRemindersFailed();
  useEffect(() => {
    if (!failed) return;
    const retry = setTimeout(refresh, 30_000);
    return () => clearTimeout(retry);
  }, [failed]);
  // And once, the standing request for the OS to do the same while the app is closed —
  // without which the rolling window stops advancing for anyone who does not open the app
  // (see @/lib/notification-refresh). Registration is idempotent and unconditional: the
  // task itself checks whether reminders are on, so switching them on later needs no
  // second registration, and switching them off leaves a task that correctly does nothing.
  useEffect(() => {
    void registerNotificationRefresh();
  }, []);
  return null;
}

// Sends a tapped prayer alert to Bönetider rather than to whichever sheet happened to be
// open (see @/lib/notification-routing). Mounted at the root, outside the syncs, because
// it is about arrival, not data. Renders nothing.
function NotificationRouting() {
  useEffect(() => subscribeNotificationRouting(), []);
  return null;
}

// One Screen Viewed event per route change, named by route file only (see @/lib/analytics).
// Renders nothing.
function ScreenViews() {
  useScreenViews();
  return null;
}

// Keep the local reminder recovery bookkeeping independent of optional reporting.
function OptionalReports() {
  const { usageSince, diagnostics } = useReporting();
  return <>
    {usageSince !== null && <ScreenViews />}
    {diagnostics && <CrashTrail />}
  </>;
}

function CrashTrail() {
  useSentryBreadcrumbs();
  return null;
}

// App Opened (cold/warm, only once the app is really in the foreground), First Open, and
// the super properties every event carries (see @/lib/analytics/useAppAnalytics). Inside
// LocationProvider because location_source is one of them. Renders nothing.
function AppAnalytics() {
  useAppAnalytics();
  useReturnSetup();
  return null;
}

// Keeps the iOS home-screen widget's prayer timeline in step with the user's settings
// and location, refreshing on every foreground. WidgetKit advances the seven-day
// timeline itself; Android receives a snapshot. Live Activities have their own
// boundary scheduler below so leaving the app open cannot strand a finished prayer.
function WidgetSync() {
  const { coords, label, locationReady } = useLocation();
  const { settings } = useSettings();
  useForegroundSync(`${widgetSignature(settings)}|${coordKey(coords)}|${label}`, locationReady, (s) => {
    void syncPrayerWidget(coords, s, label);
  });
  // The Android countdown ticks in the launcher. Refresh the solar position once
  // more when the reader returns to the home screen, using the stored schedule.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') void reloadPrayerWidget();
    });
    return () => sub.remove();
  }, []);
  return null;
}

// Owns foreground entry/expiry boundaries for both native prayer surfaces.
function PrayerActivitySync() {
  const { coords, locationReady } = useLocation();
  const { settings, settingsReady } = useSettings();
  const cancelling = Platform.OS === 'android' && !settings.notifications.enabled;
  usePrayerActivitySync(coords, settings, settingsReady && (locationReady || cancelling));
  return null;
}

// Bönetider is home. Each floating control presents a native sheet over the map.
// Settings also has a nested stack for its detail screens. Navigation lives on
// the map itself now (components/nav/MapNav) — there is no global menu overlay.
// GestureHandlerRootView is required at the very top for the dock's gestures (expo-router
// does not provide one). SettingsProvider hydrates persisted prayer settings;
// LocationProvider (nested, since it reads settings) resolves the coordinate to compute for.
export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <SettingsProvider>
          <IntroProvider>
            {/* Outside LocationProvider on purpose — the splash waits for the two storage
                reads that decide WHICH screen this launch is, never for a location fix or
                for basemap tiles. See @/lib/splash. */}
            <SplashGate />
            <LocationProvider>
              {/* One forecast for the map and the Väder screen, which are mounted together. */}
              <WeatherProvider><AppStack /></WeatherProvider>
              <NotificationSync />
              {Platform.OS === 'ios' && <CalendarObserver />}
              <NotificationRouting />
              {Platform.OS === 'ios' && <PrayerShortcutRouting />}
              <AppAnalytics />
              <OptionalReports />
              <WidgetSync />
              <PrayerActivitySync />
              <AppSystemBars />
            </LocationProvider>
          </IntroProvider>
        </SettingsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

// Read the saved appearance inside SettingsProvider. The native container can
// be visible between screens, including behind the rounded corners of a sheet.
function AppStack() {
  const c = useColors();
  const base = useActiveScheme() === 'dark' ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: { ...base.colors, background: c.paper, card: c.paper },
  };
  // Reserve the native toolbar from the first frame, before ModalHeader mounts.
  const sheet = {
    presentation: 'modal', headerShown: true, headerTitle: '', headerBackVisible: false,
    headerShadowVisible: false, headerTintColor: c.ink, headerStyle: { backgroundColor: c.paper },
  } as const;
  // The one-time Fajr alarm is as tall as what it says. Where large text could outgrow the
  // screen it opens as a full sheet, which scrolls to its end; a fitted one does not.
  const { height, fontScale } = useWindowDimensions();
  const fitted = height / fontScale >= 640
    ? { presentation: 'formSheet', sheetAllowedDetents: 'fitToContents' } as const : undefined;
  const [launchScreenAppeared, setLaunchScreenAppeared] = useState(false);
  return (
    <ThemeProvider value={theme}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: c.paper },
          // iOS can present a cold-linked modal over the map anchor as the stack mounts.
          animation: launchScreenAppeared ? 'default' : 'none',
        }}
        screenListeners={launchScreenAppeared ? undefined : ({ navigation }: { navigation: { isFocused: () => boolean } }) => ({
          transitionEnd: ({ data }) => {
            if (!data.closing && navigation.isFocused()) setLaunchScreenAppeared(true);
          },
        })}
      >
        {/* Also used when dismissTo() has to replace the current route. */}
        <Stack.Screen name="bonetider" options={{ animation: 'none' }} />
        {/* The cold-launch redirect sits above the bonetider anchor and leaves with
            dismissTo(), a pop: with the default animation the map slid in from the
            left on every launch. A popped screen uses its own animation, so none. */}
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="fajr-larm" options={alarmKit
          ? { ...sheet, ...fitted, title: 'Nästa Fajr' } : { presentation: 'modal' }} />
        <Stack.Screen name="qibla" options={{ ...sheet, title: 'Qibla' }} />
        {/* The map's other instrument. Same presentation as Qibla, from the disc
            directly under it — the two are a pair and must behave as one. */}
        <Stack.Screen name="manen" options={{ ...sheet, title: 'Månen' }} />
        {/* The third disc in that row, and the same presentation as the two above it. */}
        <Stack.Screen name="vader" options={{ ...sheet, title: 'Väder' }} />
        <Stack.Screen name="sok-plats" options={{ ...sheet, title: 'Sök ort' }} />
        <Stack.Screen name="(settings)" options={{ presentation: 'modal' }} />
        {/* Opened from the mosque detail card on the map, so it presents as a sheet
            over it and dismissing returns to the map — same as Qibla and Settings. */}
        <Stack.Screen
          name="moske-rattelse"
          dangerouslySingular={(_name, params) => typeof params.id === 'string' ? params.id : ''}
          options={{ ...sheet, title: 'Rapportera fel' }}
        />
      </Stack>
    </ThemeProvider>
  );
}
