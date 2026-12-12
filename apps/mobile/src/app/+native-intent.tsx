import { router } from 'expo-router';

import { ANALYTICS_EVENTS, afterAppOpen, analytics } from '@/lib/analytics';
import { PRAYER_COUNTDOWN_URL } from '@/widget/links';

/** Widget and countdown taps open prayer times, including when another sheet is open.
 * Consume warm links so Router doesn't push a second map over the current stack.
 * Cold starts go through the existing introduction/storage gate at `/`.
 * Home-screen widget taps are reported after this launch's App Opened. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  let url: URL;
  try {
    url = new URL(path);
  } catch {
    return path;
  }
  if (url.protocol !== 'islamse:' || url.host !== '') return path;
  if (url.pathname === '/widget/prayer-times') {
    afterAppOpen(() => {
      void analytics.track(ANALYTICS_EVENTS.WIDGET_OPENED, { cold: initial });
    });
  } else if (path !== PRAYER_COUNTDOWN_URL) {
    return path;
  }
  const preview = url.searchParams.get('preview');
  const shortcut = url.pathname === '/widget/prayer-times' && url.searchParams.get('shortcut');
  const query = shortcut === 'calendar' || shortcut === 'qibla' || shortcut === 'manen'
    ? `preview=${shortcut}`
    : preview && /^\d{4}-\d{2}-\d{2}\/(fajr|dhuhr|asr|maghrib|isha)$/.test(preview)
    ? `preview=${encodeURIComponent(preview)}` : '';
  if (initial) return query ? `/?${query}` : '/';
  // A calendar opened from Månen is controlled by a route parameter. Close it on a countdown tap.
  const destination = path === PRAYER_COUNTDOWN_URL
    ? '/bonetider?calendar=closed'
    : query ? `/bonetider?${query}` as const : '/bonetider';
  try {
    router.dismissTo(destination);
    return null;
  } catch {
    // If navigation isn't ready yet, let Router handle the intended destination.
    return destination;
  }
}
