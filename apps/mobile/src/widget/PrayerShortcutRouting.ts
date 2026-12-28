import { requireOptionalNativeModule } from 'expo';
import { router, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

interface ScreenRequests {
  takePrayerScreen(): Promise<string | null>;
  addListener(event: 'onPrayerScreen', listener: () => void): { remove(): void };
}

// Wait for the launch redirect. The map's existing shortcut handler then
// observes onboarding, dismisses any open sheet and opens the requested view.
export function PrayerShortcutRouting() {
  const ready = usePathname() !== '/';
  useEffect(() => {
    if (!ready) return;
    const native = requireOptionalNativeModule<ScreenRequests>('PrayerWidgetPlacement');
    if (!native?.takePrayerScreen) return;
    let mounted = true;
    const consume = async () => {
      if (AppState.currentState !== 'active') return;
      const shortcut = await native.takePrayerScreen().catch(() => null);
      if (mounted && (shortcut === 'qibla' || shortcut === 'times')) {
        router.dismissTo({ pathname: '/bonetider', params: { shortcut } });
      }
    };
    const refresh = () => { void consume(); };
    const screen = native.addListener('onPrayerScreen', refresh);
    const state = AppState.addEventListener('change', refresh);
    void consume();
    return () => {
      mounted = false;
      screen.remove();
      state.remove();
    };
  }, [ready]);
  return null;
}
