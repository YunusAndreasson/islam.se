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
  // Installed widgets can still send a dated preview on the tile or a row.
  // Ignore it here so every widget version opens the saved, live timetable.
  const shortcut = url.searchParams.get('shortcut');
  const target = shortcut === 'calendar' || shortcut === 'qibla' || shortcut === 'manen'
    ? shortcut : 'times';
  if (initial) return target === 'times' ? '/' : `/?shortcut=${target}`;
  // A warm launch must also clear any city, day or prayer being previewed.
  const destination = path === PRAYER_COUNTDOWN_URL
    ? '/bonetider?calendar=closed'
    : `/bonetider?shortcut=${target}` as const;
  try {
    router.dismissTo(destination);
    return null;
  } catch {
    // If navigation isn't ready yet, let Router handle the intended destination.
    return destination;
  }
}
