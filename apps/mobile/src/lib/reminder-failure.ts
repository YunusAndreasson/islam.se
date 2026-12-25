import { useSyncExternalStore } from 'react';

// Whether the latest attempt to set the prayer reminders failed. The scheduler (./notifications)
// answers here, and the map and Påminnelser say it: a reader who is not told finds out by
// missing a prayer.

let failed = false;
const listeners = new Set<() => void>();

export const remindersFailed = () => failed;
export function setRemindersFailed(next: boolean): void {
  if (next === failed) return;
  failed = next;
  for (const listener of listeners) listener();
}
export function useRemindersFailed(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, remindersFailed);
}
