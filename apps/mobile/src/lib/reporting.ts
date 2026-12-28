import KV from 'expo-sqlite/kv-store';
import { useSyncExternalStore } from 'react';

// Read before SDK startup, including headless launches. An absent preference
// (also on upgrade) or unreadable database grants neither permission.
const key = 'reportingConsent:v1';
type Consent = { usageSince: number | null; diagnostics: boolean };
function read(): Consent {
  try {
    const saved = JSON.parse(KV.getItemSync(key) ?? 'null');
    return {
      usageSince: Number.isSafeInteger(saved?.usageSince) && saved.usageSince > 0 ? saved.usageSince : null,
      diagnostics: saved?.diagnostics === true,
    };
  } catch {
    return { usageSince: null, diagnostics: false };
  }
}

let consent = read();
const listeners = new Set<() => void>();
export const reporting = () => consent;
export function observeReporting(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useReporting() {
  return useSyncExternalStore(observeReporting, reporting);
}

export function setReporting(kind: 'usage' | 'diagnostics', enabled: boolean): boolean {
  const next = kind === 'usage'
    ? { ...consent, usageSince: enabled ? consent.usageSince ?? Date.now() : null }
    : { ...consent, diagnostics: enabled };
  let saved = true;
  try {
    KV.setItemSync(key, JSON.stringify(next));
  } catch {
    // Never start without a saved opt-in. Honor withdrawal for this run even
    // when the device cannot persist it, and tell the reader to retry.
    if (enabled) return false;
    saved = false;
  }
  consent = next;
  for (const listener of listeners) listener();
  return saved;
}
