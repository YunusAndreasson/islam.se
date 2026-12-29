/**
 * Canonical copy: ~/Work/assistant/templates/use-more-contrast.ts (same code in every app that
 * has a contrast palette).
 *
 * Whether the reader has asked the system for more contrast: Increase Contrast on iOS, High
 * contrast text on Android. The system steps up its own colours for it and cannot reach an app's
 * palette, so the theme does (`useTheme`). Read as the app's code loads, before the first screen.
 */
import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

let on = false;
let started = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (next === on) return;
  on = next;
  for (const listener of listeners) listener();
}

/** Follows the setting for the life of the app: one native listener, never removed. */
function start(): void {
  if (started) return;
  started = true;
  let heard = false;
  const changed = (next: boolean) => {
    heard = true;
    set(next);
  };
  const ios = Platform.OS === 'ios';
  AccessibilityInfo.addEventListener(ios ? 'darkerSystemColorsChanged' : 'highTextContrastChanged', changed);
  const read = ios ? AccessibilityInfo.isDarkerSystemColorsEnabled() : AccessibilityInfo.isHighTextContrastEnabled();
  read.then(
    (value) => {
      // A change heard while the read was under way is newer than the read.
      if (!heard) set(value);
    },
    () => undefined,
  );
}

start();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => on;

export function useMoreContrast(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
