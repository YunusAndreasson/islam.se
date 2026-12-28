import { expect, it, jest } from '@jest/globals';
import { alarmPlan, type AlarmBridge, reconcileAlarms, upcomingFajr, syncFajrAlarms } from './fajr-alarm';
import { at, first } from '@/test-utils/at';
import { nextAlertAt } from './notifications';
import { formatTime } from './prayer-times';
import { DEFAULT_SETTINGS } from './settings/types';

const coords = { latitude: 59.3293, longitude: 18.0686 };
const now = Date.parse('2026-03-27T23:00:00Z');
const days = upcomingFajr(coords, DEFAULT_SETTINGS, now);
const daily = { daily: true, lead: 10, exception: null };
const plan = alarmPlan(days, daily, now);

function bridge() {
  const alarms = new Map<string, number>();
  const titles = new Map<string, string>();
  const api: AlarmBridge & { titles: Map<string, string> } = {
    titles,
    supported: true,
    authorize: jest.fn(async () => true),
    snapshot: async () => ({ permission: 'authorized', alarms: [...alarms].map(([id, at]) => ({ id, at })) }),
    schedule: jest.fn(async (id: string, at: number, title: string) => {
      alarms.set(id, at);
      titles.set(id, title);
      return 'scheduled' as const;
    }),
    cancel: jest.fn(async (id: string) => { alarms.delete(id); titles.delete(id); }),
    addListener: () => ({ remove() {} }),
  };
  return api;
}

it('follows Stockholm civil dates and recalculates through the DST change', () => {
  expect(plan).toHaveLength(30);
  expect(plan.slice(0, 3).map(a => a.day)).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
  expect(at(plan, 1).at - first(plan).at).not.toBe(86400000);
  expect(plan.every(a => a.fajr - a.at === 600000)).toBe(true);
  expect(alarmPlan(days, DEFAULT_SETTINGS.fajrAlarm, now)).toEqual([]);
});

it('applies one exception without changing the following day, including leads across midnight', () => {
  const day = '2026-03-28';
  const single = [{ day, fajr: now + 86400000 + 600000 }];
  const alarm = { daily: false, lead: 0, exception: { day, lead: 60 } };
  expect(first(alarmPlan(single, alarm, now)).at).toBe(now + 86400000 - 3000000);
  expect(alarmPlan(days, alarm, now)).toHaveLength(1);
  expect(alarmPlan(days, { ...daily, exception: { day, lead: null } }, now)).toEqual(plan.slice(1));
  expect(first(alarmPlan(days, { ...daily, exception: { day, lead: 0 } }, now)).at).toBe(first(days).fajr);
  expect(alarmPlan(days, daily, first(plan).at)).toEqual(plan.slice(1));
  expect(alarmPlan([], daily, now)).toEqual([]);
});

// The full-screen alarm said only »Fajr« up to an hour before Fajr.
it('an early alarm names the time of Fajr, and one at Fajr reads like the reminder', async () => {
  const early = bridge();
  await reconcileAlarms(early, plan.slice(0, 1));
  expect([...early.titles.values()]).toEqual(['Fajr ' + formatTime(new Date(first(plan).fajr))]);
  const onTime = bridge();
  await reconcileAlarms(onTime, alarmPlan(days, { ...daily, lead: 0 }, now).slice(0, 1));
  expect([...onTime.titles.values()]).toEqual(['Dags för Fajr']);
});

it('a new lead with the same ringing time replaces the title without a silent morning', async () => {
  const api = bridge();
  const original = first(plan);
  await reconcileAlarms(api, [original]);
  // Fajr moves ten minutes later and the lead grows as much: the phone rings at the same moment.
  const moved = first(alarmPlan([{ day: original.day, fajr: original.fajr + 600000 }, at(days, 1)], { ...daily, lead: 20 }, now));
  expect(moved.at).toBe(original.at);
  const cancel = api.cancel;
  const armedAtCancel: number[] = [];
  api.cancel = async id => { armedAtCancel.push((await api.snapshot()).alarms.length); await cancel(id); };
  expect((await reconcileAlarms(api, [moved])).confirmed).toEqual([moved]);
  expect(armedAtCancel).toEqual([2]);
  expect([...api.titles.values()]).toEqual(['Fajr ' + formatTime(new Date(moved.fajr))]);
  expect((await api.snapshot()).alarms).toHaveLength(1);
});

it('retitles an early alarm set before alarms had titles, and leaves one at Fajr alone', async () => {
  const untitled = (row: typeof plan[number]) => row.id.slice(0, 24) + '0000' + row.id.slice(-8);
  const early = bridge();
  await early.schedule(untitled(first(plan)), first(plan).at, 'Fajr');
  await reconcileAlarms(early, plan.slice(0, 1));
  expect([...early.titles.values()]).toEqual(['Fajr ' + formatTime(new Date(first(plan).fajr))]);
  await reconcileAlarms(early, plan.slice(0, 1));
  expect(early.schedule).toHaveBeenCalledTimes(2);

  const onTime = first(alarmPlan(days, { ...daily, lead: 0 }, now));
  const api = bridge();
  await api.schedule(untitled(onTime), onTime.at, 'Fajr');
  expect((await reconcileAlarms(api, [onTime])).confirmed).toEqual([onTime]);
  expect(api.schedule).toHaveBeenCalledTimes(1);
});

// Thirty mornings without opening the app, and the reader was simply not woken.
it('the last morning of a daily alarm says so, until more have been added', async () => {
  const api = bridge();
  const titles = (rows: typeof plan) => rows.map(row => api.titles.get(row.id));
  const marked = / · Sista larmet, öppna appen$/;
  expect((await reconcileAlarms(api, plan)).confirmed).toEqual(plan);
  expect(titles(plan).map(title => marked.test(title!))).toEqual([...Array(29).fill(false), true]);

  const later = alarmPlan(upcomingFajr(coords, DEFAULT_SETTINGS, now + 86400000), daily, now + 86400000);
  jest.mocked(api.schedule).mockClear();
  expect((await reconcileAlarms(api, later)).confirmed).toEqual(later);
  expect(titles(later).map(title => marked.test(title!))).toEqual([...Array(29).fill(false), true]);
  // The new morning, and the former last one under its ordinary title.
  expect(api.schedule).toHaveBeenCalledTimes(2);

  const { day } = first(days);
  const once = alarmPlan(days, { daily: false, lead: 0, exception: { day, lead: 10 } }, now);
  await reconcileAlarms(api, once);
  expect(titles(once).map(title => marked.test(title!))).toEqual([false]);
});

it('clears every predecessor of a morning, also when an interrupted change left one behind', async () => {
  const api = bridge();
  const row = first(plan);
  const id = (named: string, slot = '0000') => `fa170001-${slot}-4000-8000-${named}${row.id.slice(-8)}`;
  await api.schedule(id('0401'), row.at - 60000, 'Fajr 04:01');
  await api.schedule(id('0402', '0001'), row.at - 120000, 'Fajr 04:02');
  expect(await reconcileAlarms(api, [row])).toMatchObject({ confirmed: [row], remaining: [], issue: null });
  expect((await api.snapshot()).alarms).toEqual([{ id: row.id, at: row.at }]);
});

it('only changes mismatches and never prompts during reconciliation', async () => {
  const api = bridge();
  expect((await reconcileAlarms(api, plan)).confirmed).toEqual(plan);
  await reconcileAlarms(api, plan);
  expect(api.schedule).toHaveBeenCalledTimes(30);
  await reconcileAlarms(api, plan.slice(1));
  expect(api.cancel).toHaveBeenCalledTimes(1);
  const moved = alarmPlan(upcomingFajr({ ...coords, longitude: 14 }, DEFAULT_SETTINGS, now), daily, now);
  expect((await reconcileAlarms(api, moved)).confirmed).toEqual(moved);
  expect(api.authorize).not.toHaveBeenCalled();
});

it('reports only verified alarms on capacity errors, silent rejection and permission loss', async () => {
  const api = bridge();
  const schedule = api.schedule;
  api.schedule = (id, epoch, title) => id === at(plan, 1).id ? Promise.reject(new Error('limit')) : schedule(id, epoch, title);
  expect(await reconcileAlarms(api, plan)).toMatchObject({ issue: 'limited', confirmed: plan.slice(0, 1) });
  const missing = bridge();
  missing.schedule = async () => 'scheduled';
  expect(await reconcileAlarms(missing, plan)).toMatchObject({ issue: 'failed', confirmed: [] });
  api.snapshot = async () => ({ permission: 'denied', alarms: [] });
  expect(await reconcileAlarms(api, plan)).toMatchObject({ permission: 'denied', confirmed: [] });
});

it('does not interrupt a snoozing alarm when refilling the schedule', async () => {
  const api = bridge();
  api.snapshot = async () => ({ permission: 'authorized', alarms: [{ id: first(plan).id, active: true }] });
  expect((await reconcileAlarms(api, [])).active).toBe(true);
  expect(api.cancel).not.toHaveBeenCalled();
});

it('suppresses only the Fajr reminder at the verified instant', () => {
  const n = DEFAULT_SETTINGS.notifications;
  const settings = { ...DEFAULT_SETTINGS, notifications: { ...n, enabled: true, lead: { ...n.lead, fajr: 10 },
    prayers: { ...n.prayers, fajr: true } } };
  expect(nextAlertAt(coords, settings, now)?.fireAt.getTime()).toBe(first(plan).at);
  expect(nextAlertAt(coords, settings, now, plan)?.fireAt.getTime()).not.toBe(first(plan).at);
  expect(nextAlertAt(coords, settings, now, [{ at: first(plan).at + 60000 }])?.fireAt.getTime()).toBe(first(plan).at);
});

it('re-reads native coverage and clears confirmation on failed readback or disabling', async () => {
  const api = bridge();
  const settings = { ...DEFAULT_SETTINGS, fajrAlarm: daily };
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    expect((await syncFajrAlarms(coords, settings, null)).confirmed).toEqual([]);
    expect((await syncFajrAlarms(coords, settings, api)).confirmed).toEqual(plan);
    expect((await syncFajrAlarms(coords, settings, api)).confirmed).toEqual(plan);
    expect(api.schedule).toHaveBeenCalledTimes(30);
    expect((await syncFajrAlarms(coords, DEFAULT_SETTINGS, api)).confirmed).toEqual([]);
    expect(api.cancel).toHaveBeenCalledTimes(30);
    api.snapshot = async () => { throw new Error('offline'); };
    expect(await syncFajrAlarms(coords, settings, api)).toMatchObject({ issue: 'unknown', confirmed: [] });
  } finally { clock.mockRestore(); }
});

it('does not claim a successful cancellation or replacement after a native failure', async () => {
  const api = bridge();
  await reconcileAlarms(api, plan);
  api.cancel = async () => { throw new Error('failed'); };
  expect((await reconcileAlarms(api, [])).issue).toBe('failed');
  const moved = alarmPlan(days, { ...daily, lead: 15 }, now);
  expect((await reconcileAlarms(api, moved)).issue).toBe('failed');
  const expired = bridge();
  expired.schedule = async () => 'expired';
  expect((await reconcileAlarms(expired, plan)).issue).toBe('failed');
});

it('retains the original until the replacement has been read back, including a silent rejection', async () => {
  const api = bridge();
  const original = first(plan);
  await reconcileAlarms(api, [original]);
  const earlier = { ...original, at: original.at - 300000 };
  const schedule = api.schedule;
  for (const result of ['expired', 'scheduled'] as const) {
    api.schedule = async () => result;
    expect(await reconcileAlarms(api, [earlier])).toMatchObject({ issue: 'failed', remaining: [original.at] });
    expect((await api.snapshot()).alarms).toEqual([{ id: original.id, at: original.at }]);
  }
  api.schedule = schedule;
  expect((await reconcileAlarms(api, [earlier])).confirmed).toEqual([earlier]);
  expect((await api.snapshot()).alarms).toHaveLength(1);
  expect((await reconcileAlarms(api, [original])).confirmed).toEqual([original]);
  expect((await api.snapshot()).alarms).toEqual([{ id: original.id, at: original.at }]);
});

it('restores tomorrow at capacity by yielding only the farthest scheduled morning', async () => {
  const api = bridge();
  await reconcileAlarms(api, plan.slice(1, 4));
  const schedule = api.schedule;
  api.schedule = async (id, epoch, title) => (await api.snapshot()).alarms.length >= 3 ? 'full' : schedule(id, epoch, title);
  expect(await reconcileAlarms(api, plan)).toMatchObject({ issue: 'limited', confirmed: plan.slice(0, 3) });
  expect(api.cancel).toHaveBeenCalledTimes(1);
  expect(api.cancel).toHaveBeenCalledWith(at(plan, 3).id);
});

it('restores the released slot if iOS rejects the priority alarm', async () => {
  const api = bridge();
  await reconcileAlarms(api, plan.slice(1, 3));
  const schedule = api.schedule;
  api.schedule = async (id, epoch, title) => (await api.snapshot()).alarms.length >= 2 ? 'full'
    : id === first(plan).id ? 'expired' : schedule(id, epoch, title);
  expect(await reconcileAlarms(api, plan)).toMatchObject({ issue: 'failed', confirmed: plan.slice(1, 3) });
  expect(api.titles.get(at(plan, 2).id)).toBe('Fajr ' + formatTime(new Date(at(plan, 2).fajr)));
});

it('does not rearm a completed one-off after Fajr moves ten minutes later', async () => {
  const api = bridge();
  const day = first(plan).day;
  const settings = { ...DEFAULT_SETTINGS, fajrAlarm: { daily: false, lead: 0, exception: { day, lead: 0 } } };
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    const armed = await syncFajrAlarms(coords, settings, api);
    const wake = first(armed.confirmed);
    await api.cancel(wake.id);
    clock.mockReturnValue(wake.at + 60000);
    const changed = { ...settings, adjustments: { ...settings.adjustments, fajr: 10 } };
    expect(first(upcomingFajr(coords, changed, Date.now())).day).toBe(day);
    expect(await syncFajrAlarms(coords, changed, api)).toMatchObject({ consumed: day, confirmed: [] });
    expect(api.schedule).toHaveBeenCalledTimes(1);
  } finally { clock.mockRestore(); }
});

it('cancels snooze on explicit disable and verifies that it disappeared', async () => {
  const api = bridge();
  let active = true;
  api.snapshot = async () => ({ permission: 'authorized', alarms: active ? [{ id: first(plan).id, active }] : [] });
  api.cancel = async () => {};
  expect(await syncFajrAlarms(coords, DEFAULT_SETTINGS, api)).toMatchObject({ active: true, issue: 'failed' });
  api.cancel = async () => { active = false; };
  expect(await syncFajrAlarms(coords, DEFAULT_SETTINGS, api)).toMatchObject({ active: false, issue: null });
});

it('retries a transient readback error without repeating the write', async () => {
  const api = bridge();
  const snapshot = api.snapshot.bind(api);
  let reads = 0;
  api.snapshot = async () => {
    if (++reads === 2) throw new Error('unavailable');
    return snapshot();
  };
  expect((await reconcileAlarms(api, plan.slice(0, 1))).confirmed).toEqual(plan.slice(0, 1));
  expect(api.schedule).toHaveBeenCalledTimes(1);
});
