import { requireOptionalNativeModule } from 'expo';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { alertContent } from './alert-copy';
import { computePrayerTimes, formatTime, type LatLng, PRAYER_LABELS } from './prayer-times';
import type { FajrAlarmSettings, PrayerSettings } from './settings/types';
import { storage } from './storage';
import { zonePrayerDate } from './zone-time';

interface NativeSnapshot {
  permission: 'authorized' | 'denied' | 'unknown';
  alarms: { id: string; at?: number; active?: boolean }[];
}
export interface AlarmBridge {
  supported: boolean;
  snapshot(): Promise<NativeSnapshot>;
  authorize(this: void): Promise<boolean>;
  schedule(this: void, id: string, at: number, title: string): Promise<'scheduled' | 'full' | 'expired' | 'unavailable'>;
  cancel(this: void, id: string): Promise<void>;
  addListener(event: 'onAlarmsChanged', listener: () => void): { remove(): void };
}

const native = Platform.OS === 'ios' ? requireOptionalNativeModule?.<AlarmBridge>('FajrAlarm') : null;
export const alarmKit = native?.supported === true ? native : null;

export function prayerDay(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function leadOnDay(alarm: FajrAlarmSettings, day: string) {
  return alarm.exception?.day === day ? alarm.exception.lead : alarm.daily ? alarm.lead : null;
}

export function upcomingFajr(coords: LatLng, settings: PrayerSettings, now: number, days = 30) {
  const result: { day: string; fajr: number }[] = [];
  const today = zonePrayerDate(now);
  for (let d = -1; d < days; d++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d, 12);
    const fajr = computePrayerTimes(coords, date, settings).fajr.getTime();
    if (Number.isFinite(fajr) && fajr > now) result.push({ day: prayerDay(date), fajr });
  }
  return result.sort((a, b) => a.fajr - b.fajr);
}

export function alarmPlan(days: ReturnType<typeof upcomingFajr>, alarm: FajrAlarmSettings, now: number) {
  const rings = days.flatMap(({ day, fajr }) => {
    const lead = leadOnDay(alarm, day);
    if (lead === null) return [];
    const at = fajr - lead * 60_000;
    // A reserved UUID range keeps ownership identifiable even after an interrupted write.
    // AlarmKit does not say what an alarm is titled, so the ID also carries the time of Fajr
    // that the title names. 0000: no lead, or an alarm set before alarms had a title.
    const named = lead > 0 ? formatTime(new Date(fajr)).replace(':', '') : '0000';
    const id = 'fa170001-0000-4000-8000-' + named + day.replaceAll('-', '');
    return at > now ? [{ id, at, day, fajr }] : [];
  });
  // Only the app can set more mornings, so the last one of a daily alarm has to say that it is
  // the last. Its ID carries that too, since the title is compared through the ID: the mark
  // goes as soon as later mornings have been added.
  const last = rings.at(-1);
  if (alarm.daily && last) last.id = last.id.replace('-8000-', LAST);
  return rings;
}
const LAST = '-8001-';

type AlarmPlan = ReturnType<typeof alarmPlan>;

/** An alarm that rings early must not read as if Fajr has begun. The clock time stays true
 *  after a snooze; »om 30 min« would not. */
function alarmTitle({ id, at, fajr }: AlarmPlan[number]) {
  const time = new Date(fajr);
  const title = at < fajr ? `${PRAYER_LABELS.fajr} ${formatTime(time)}` : alertContent('fajr', time, 0).title;
  return id.includes(LAST) ? `${title} · Sista larmet, öppna appen` : title;
}

interface Status {
  permission: NativeSnapshot['permission'];
  confirmed: AlarmPlan;
  active: boolean;
  verifiedFor?: string;
  consumed?: string;
  remaining?: number[];
  issue: 'unknown' | 'failed' | 'limited' | 'missing' | null;
}
const initial: Status = { permission: 'unknown', confirmed: [], active: false, issue: null };
let status = initial;
const subscribers = new Set<() => void>();
function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
export function getAlarmStatus() { return status; }
export function useAlarmStatus() { return useSyncExternalStore(subscribe, getAlarmStatus); }

// Alternate between two IDs per prayer date and title. A crash during replacement can
// leave both IDs armed, so every pass also cleans up duplicate predecessors.
const alternate = (id: string) => id.replace('fa170001-0000-', 'fa170001-0001-');
/** The prayer date an alarm belongs to. */
const owner = (id: string) => id.slice(-8);
const sameTitle = (a: string, b: string) => a.slice(-17) === b.slice(-17);

async function readAlarms(bridge: AlarmBridge) {
  try { return await bridge.snapshot(); }
  catch { return bridge.snapshot(); }
}

type Scheduled = { id: string; at: number };
async function place(bridge: AlarmBridge, titleOf: (id: string) => string, target: Scheduled, later?: Scheduled) {
  const write = (row: Scheduled) => bridge.schedule(row.id, row.at, titleOf(row.id)).catch(() => 'unavailable' as const);
  const result = await write(target);
  if (result !== 'full' || !later) return result;
  // Only an explicit capacity error allows sacrificing a later morning.
  await bridge.cancel(later.id);
  const retry = await write(target);
  if (retry !== 'scheduled') await write(later);
  return retry;
}

export async function reconcileAlarms(bridge: AlarmBridge, desired: AlarmPlan, disable = false): Promise<Status> {
  const before = await readAlarms(bridge);
  if (before.permission !== 'authorized') return { ...initial, permission: before.permission };
  const existing = new Map(before.alarms.map(row => [row.id, row]));
  const wanted = new Map(desired.map(row => [owner(row.id), row]));
  const titleOf = (id: string) => alarmTitle(wanted.get(owner(id))!);
  let changed = false;
  async function remove(id: string) {
    changed = true;
    try {
      await bridge.cancel(id);
      existing.delete(id);
    } catch { /* The final snapshot determines whether cancellation succeeded. */ }
  }
  for (const row of before.alarms) {
    if (row.active ? disable : !wanted.has(owner(row.id))) await remove(row.id);
  }
  for (const row of desired) {
    const previous = [...existing.values()].filter(a => owner(a.id) === owner(row.id));
    if (previous.some(a => a.active)) continue;
    const match = previous.find(a => a.at === row.at && sameTitle(a.id, row.id));
    if (match) {
      for (const old of previous) if (old !== match) await remove(old.id);
      continue;
    }
    const original = previous[0];
    const id = original?.id === row.id ? alternate(row.id) : row.id;
    if (existing.has(id)) {
      await remove(id);
      if (existing.has(id)) break;
    }
    const later = [...existing.values()]
      .filter((a): a is Scheduled => !a.active && a.at !== undefined && a.at > row.at &&
        owner(a.id) !== owner(row.id) && (wanted.get(owner(a.id))?.at ?? 0) > row.at)
      .sort((a, b) => b.at - a.at)[0];
    changed = true;
    try {
      const result = await place(bridge, titleOf, { id, at: row.at }, later);
      if (result !== 'scheduled') break;
    } catch { break; }
    if (original || later) {
      // A replacement may have used a later slot. Refresh the working set
      // before deciding which later mornings still need to be filled.
      let checked: NativeSnapshot;
      try { checked = await readAlarms(bridge); }
      catch (error) {
        if (original) await remove(id);
        throw error;
      }
      existing.clear();
      for (const a of checked.alarms) existing.set(a.id, a);
      if (existing.get(id)?.at !== row.at) {
        if (later && !existing.has(later.id)) await place(bridge, titleOf, later);
        break;
      }
      for (const old of previous) if (old.id !== id && !existing.get(old.id)?.active) await remove(old.id);
    }
  }
  const after = changed ? await readAlarms(bridge) : before;
  if (after.permission !== 'authorized') return { ...initial, permission: after.permission };
  const scheduled = after.alarms.filter((a): a is Scheduled => !a.active && a.at !== undefined);
  const confirmed = desired.filter(row => scheduled.some(a => owner(a.id) === owner(row.id) && a.at === row.at));
  const remaining = scheduled.filter(a => wanted.get(owner(a.id))?.at !== a.at).map(a => a.at);
  const active = after.alarms.some(a => a.active);
  const issue = remaining.length || (disable && active) || confirmed[0] !== desired[0] ? 'failed'
    : confirmed.length < desired.length ? 'limited' : null;
  return { permission: after.permission, confirmed, remaining, active, issue };
}

// A verified one-off belongs to its prayer date. Once its last armed instant
// has passed, neither a settings edit nor travel can resurrect that occurrence.
const receiptKey = 'fajrAlarmOccurrence:v1';

export async function syncFajrAlarms(coords: LatLng, settings: PrayerSettings, bridge = alarmKit) {
  if (!bridge) return initial;
  let next: Status;
  try {
    const now = Date.now();
    const alarm = settings.fajrAlarm;
    const once = alarm.exception;
    const days = alarm.daily || once ? upcomingFajr(coords, settings, now) : [];
    const receipt = once && once.lead !== null ? await storage.getItem(receiptKey) : null;
    const [day, at] = receipt?.split('/') ?? [];
    const consumed = once && day === once.day && Number(at) <= now ? day : undefined;
    const plan = alarmPlan(days, alarm, now).filter(row => row.day !== consumed);
    next = await reconcileAlarms(bridge, plan, !alarm.daily && !once);
    next.consumed = consumed;
    if (next.permission === 'authorized') {
      next.verifiedFor = JSON.stringify(alarm);
      const armed = next.confirmed.find(row => row.day === once?.day);
      if (receipt && !armed && !consumed && !next.issue && !next.active) {
        await storage.removeItem(receiptKey);
      }
      if (armed) {
        const value = armed.day + '/' + armed.at;
        if (value !== receipt) await storage.setItem(receiptKey, value);
      }
    }
    if (alarm.daily && !plan.length && !next.issue) next.issue = 'missing';
  } catch {
    next = { ...initial, issue: 'unknown' };
  }
  if (JSON.stringify(status) !== JSON.stringify(next)) {
    status = next;
    subscribers.forEach(listener => listener());
  }
  return status;
}
