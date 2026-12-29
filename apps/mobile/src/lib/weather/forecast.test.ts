import { formatTime } from '../prayer-times';
import { hourlyForecast } from './hourly';
import { afterEach, expect, it, jest } from '@jest/globals';
import { addNetworkStateListener, type NetworkStateEvent } from 'expo-network';
import { DEFAULT_ZONE, setDisplayZone } from '@/lib/zone-time';
import { storage } from '@/lib/storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { type Bundle, HOUR, localForecast, phenomena, severity, symbol, validBundle } from './forecast';
import { weekday } from './occasions';
import { refresh, useWeather, WeatherProvider } from './useWeather';

const start = Date.UTC(2026, 9, 25, 0); // repeated local hour in Stockholm
const here = { latitude: 59.33, longitude: 18.07 };
// One reading for the middle cell at each hour and plane. Temperature, both winds and
// the sky byte are written as the server writes them: the change from the hour before.
type Reading = (hour: number, plane: number) => number | undefined;
const SW_HALF_CLOUD = 10 * 9 + 4;
function fixture(override: Reading = () => undefined): Bundle {
  const blocks: string[] = [];
  const last = [0, 0, 0, 0, 0, 0, 0];
  for (let h = 0; h < 48; h++) {
    const hour = [h === 0 ? 120 : 128, h === 0 ? 19 : 1, h === 0 ? 70 : 10, 8, 24, 5, SW_HALF_CLOUD];
    hour.forEach((standard, plane) => {
      const n = override(h, plane) ?? standard;
      const coded = [0, 3, 4, 6].includes(plane) && n !== 255 ? (n - last[plane]! + 255) % 255 : n;
      if (n !== 255) last[plane] = n;
      blocks.push(Buffer.from([0, coded, 2]).toString('base64'));
    });
  }
  const day = (n: number) => Buffer.from([0, n, 2]).toString('base64');
  const daily = Array.from({ length: 8 }, (_, d) => [118 - d, 132 + d, d === 2 ? 26 : 3, d === 2 ? 80 : 20].map(day)).flat();
  return {
    forecast: { v: 2, start, created: start, id: 'a'.repeat(20), blocks, daily: { first: Date.UTC(2026, 9, 25, 23), blocks: daily } },
    grid: { points: [[17,59],[18.07,59.33],[20,66]], outline: [[[10,55],[25,55],[25,70],[10,70]]] },
    etag: '"test"',
  };
}

it('matches hourly intervals in UTC and looks back across the hour for the walk', () => {
  const local = localForecast(fixture(), here)!;
  expect(local.at(start + HOUR)).toMatchObject({
    temperature: -4, icon: 'rain', code: 19, probability: 70, wind: 4, gust: 12, amount: 0.5, direction: 225, cloud: 4,
  });
  expect(local.at(start + 1.5 * HOUR)).toMatchObject({ temperature: -2, icon: 'clearNight' });
  expect(local.journey(start + 1.25 * HOUR)?.probability).toBe(70);
  expect(local.journey(start + 1.5 * HOUR)?.probability).toBe(10);
  expect(local.at(start + 12 * HOUR)?.icon).toBe('sunny');
  expect(local.at(start - 1)).toBeUndefined();
  expect(local.at(start + 48 * HOUR + 1)).toBeUndefined();
  expect(local.at(NaN)).toBeUndefined();
});

it('handles the simplified coast, missing values, stale forecasts and foreign locations', () => {
  const bundle = fixture();
  bundle.grid.outline = [[[15,60],[15,61],[16,60]]];
  expect(validBundle(bundle, start)).toBe(true);
  expect(localForecast(bundle, here)?.at(start)).toBeDefined();
  expect(localForecast(bundle, {latitude:55.68,longitude:12.57})).toBeUndefined();
  expect(validBundle(bundle, start + 6*HOUR)).toBe(false);
  bundle.forecast.blocks[0] = '////';
  expect(localForecast(bundle, here)?.at(start)).toBeUndefined();
  bundle.forecast.blocks.pop();
  expect(validBundle(bundle, start)).toBe(false);
});

it('uses a weather glyph for each SMHI code', () => {
  expect(Array.from({ length: 27 }, (_, i) => symbol(i+1, false))).toEqual([
    'sunny','sunny','cloudDay','cloudDay','cloudy','cloudy','fog',
    'showersDay','showersDay','heavyRain','storm','sleet','sleet','sleet','snow','snow','heavySnow',
    'drizzle','rain','heavyRain','storm','sleet','sleet','sleet','snow','snow','heavySnow',
  ]);
  expect([1, 3, 8, 9, 10].map(code => symbol(code, true))).toEqual([
    'clearNight', 'cloudNight', 'showersNight', 'showersNight', 'heavyRain',
  ]);
});

it('reads what is falling, how hard and whether it passes from the SMHI code', () => {
  expect(phenomena(1)).toEqual({ intensity: 0, showers: false, thunder: false, fog: false });
  expect(phenomena(7).fog).toBe(true);
  expect(phenomena(8)).toMatchObject({ falling: 'rain', intensity: 1, showers: true });
  expect(phenomena(14)).toMatchObject({ falling: 'sleet', intensity: 3, showers: true });
  expect(phenomena(16)).toMatchObject({ falling: 'snow', intensity: 2, showers: true });
  expect(phenomena(20)).toMatchObject({ falling: 'rain', intensity: 3, showers: false });
  expect(phenomena(23)).toMatchObject({ falling: 'sleet', intensity: 2, showers: false });
  expect(phenomena(27)).toMatchObject({ falling: 'snow', intensity: 3, showers: false });
  expect(phenomena(11)).toMatchObject({ thunder: true, showers: true });
  expect(phenomena(21)).toMatchObject({ thunder: true, showers: false });
  expect([8, 21, 7, 4].map(code => severity({ code }))).toEqual([2, 3, 1, 0]);
});

it('carries difference-coded readings across an hour that has none', () => {
  const local = localForecast(fixture((h, plane) => h === 3 && plane !== 1 ? 255 : h === 4 && plane === 3 ? 20 : undefined), here)!;
  expect(local.at(start + 3.5 * HOUR)).toBeUndefined();
  expect(local.at(start + 5 * HOUR)).toMatchObject({ temperature: 0, wind: 10, gust: 12, cloud: 4, direction: 225 });
  expect(local.at(start + 6 * HOUR)?.wind).toBe(4);
});

it('reads the outlook by Swedish day and skips a day the server left empty', () => {
  const bundle = fixture();
  bundle.forecast.daily.blocks[4] = Buffer.from([0, 255, 2]).toString('base64');
  const { days } = localForecast(bundle, here)!;
  expect(days).toHaveLength(7);
  expect(days[0]).toEqual({
    start: Date.UTC(2026, 9, 25, 23), low: -5, high: 2, icon: 'cloudDay', condition: 'Växlande molnighet', code: 3, probability: 20,
  });
  // The second day is the empty one, so the next is two midnights on.
  expect(days[1]).toMatchObject({ start: Date.UTC(2026, 9, 27, 23), low: -6, high: 3, icon: 'snow', probability: 80 });
  bundle.forecast.daily.blocks.pop();
  expect(validBundle(bundle, start)).toBe(false);
});

it.each(['Europe/London', 'America/Los_Angeles', 'Asia/Tokyo'])('names the outlook’s days as in Sweden on a phone in %s', zone => {
  const names = () => localForecast(fixture(), here)!.days.map(day => weekday(day.start));
  const swedish = names();
  expect(swedish.slice(0, 2)).toEqual(['måndag', 'tisdag']);
  setDisplayZone(zone);
  try {
    expect(names()).toEqual(swedish);
  } finally {
    setDisplayZone(DEFAULT_ZONE);
  }
});

it('loses a damaged reading, and the hours counted from it, but never the whole forecast', () => {
  const bundle = fixture();
  const damage = (hour: number, plane: number) => { bundle.forecast.blocks[hour * 7 + plane] = 'A*AA'; };
  damage(2, 2); // the risk of rain, stored as it is
  damage(5, 3); // the wind, stored as a change
  bundle.forecast.daily.blocks[0] = 'A*AA';
  expect(validBundle(bundle, start)).toBe(true);
  const local = localForecast(bundle, here)!;
  expect(local.at(start + 2 * HOUR)?.probability).toBe(10);
  expect(local.at(start + 3 * HOUR)?.probability).toBeUndefined();
  expect(local.at(start + 4 * HOUR)?.probability).toBe(10);
  expect(local.at(start + 5 * HOUR)?.wind).toBe(4);
  expect(local.at(start + 6 * HOUR)).toMatchObject({ temperature: 0, wind: undefined, gust: 12 });
  expect(local.at(start + 9 * HOUR)?.wind).toBeUndefined();
  expect(local.days).toHaveLength(7);
});

it('requests only national data, reuses geometry and sends nothing when disabled', async () => {
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  const view = await renderHook(() => useWeather(false, true, here));
  expect(fetch).not.toHaveBeenCalled();
  await view.unmount();
  const {forecast, grid} = fixture();
  forecast.start = forecast.created = Date.now();
  const response = (value: unknown) => new Response(JSON.stringify(value), { headers: { ETag: '"test"' } });
  fetch.mockResolvedValueOnce(response(forecast)).mockResolvedValueOnce(response(grid))
    .mockResolvedValueOnce(response(forecast));
  const signal = new AbortController().signal;
  const cached = await refresh(undefined,signal);
  expect(cached?.grid).toEqual(grid);
  await refresh(cached,signal);
  const base = 'https://islam.se/api/weather/v2/';
  expect(fetch.mock.calls).toEqual([
    [base+'sweden',{ signal, headers: {} }],
    [base+'grid-'+forecast.id,{ signal }],
    [base+'sweden',{ signal, headers: { 'If-None-Match': '"test"' } }],
  ]);
});

it('keeps the usable national cache offline and rematches locally without fetching on movement', async () => {
  const bundle = fixture();
  bundle.forecast.start = bundle.forecast.created = Date.now();
  const cached = jest.spyOn(storage, 'getItem').mockResolvedValueOnce(JSON.stringify(bundle));
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  fetch.mockRejectedValueOnce(new Error('offline'));
  try {
    const view = await renderHook((point: typeof here) => useWeather(true, true, point, true), { initialProps: here });
    await waitFor(() => expect(view.result.current?.at(Date.now())?.temperature).toBe(-4));
    await view.rerender({latitude: 66, longitude: 20});
    expect(view.result.current?.at(Date.now())?.temperature).toBe(-63);
    expect(fetch).toHaveBeenCalledTimes(1);
    await view.unmount();
  } finally {
    cached.mockRestore();
  }
});

it('keeps elapsed hours across DST and gaps, trimming only unavailable trailing hours', () => {
  const local = localForecast(fixture(), here)!;
  const samples = hourlyForecast(local, start);
  expect(samples).toHaveLength(25);
  expect(samples.slice(0, 2).map(s => formatTime(new Date(s.at)))).toEqual(['02:00', '02:00']);
  const spring = Date.UTC(2026, 2, 29, 0);
  const limited = hourlyForecast({ ...local, at: t => t === spring + 2*HOUR || t > spring + 3*HOUR
    ? undefined : local.at(start) }, spring + HOUR/2);
  expect(limited.map(s => formatTime(new Date(s.at)))).toEqual(['01:30', '03:00', '04:00', '05:00']);
  expect(limited[2]?.weather).toBeUndefined();
  expect(hourlyForecast(local, start + 47*HOUR)).toHaveLength(2);
});

it('stops displaying late-published data at the forecast window limit even on HTTP 304', async () => {
  jest.useFakeTimers();
  const bundle = fixture();
  const expires = start + 7*HOUR;
  bundle.forecast.created = start + 5*HOUR;
  jest.setSystemTime(expires - 30_000);
  const cached = jest.spyOn(storage, 'getItem').mockResolvedValue(JSON.stringify(bundle));
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  fetch.mockResolvedValueOnce({ status: 304 } as Response)
    .mockResolvedValueOnce({ status: 304 } as Response)
    .mockResolvedValueOnce({ status: 304 } as Response);
  try {
    const view = await renderHook(() => useWeather(true, true, here, true));
    expect(view.result.current).toBeDefined();
    await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
    expect(view.result.current).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(async () => { await jest.advanceTimersByTimeAsync(10*60_000); });
    expect(fetch).toHaveBeenCalledTimes(3);
    await view.unmount();
  } finally {
    cached.mockRestore();
    jest.useRealTimers();
  }
});

it('replaces the cached forecast and keeps the new one through the old expiry', async () => {
  jest.useFakeTimers();
  const cached = fixture();
  const now = start + 6*HOUR - 30_000;
  jest.setSystemTime(now);
  const updated = { ...cached.forecast, start: start + 5*HOUR, created: now };
  const read = jest.spyOn(storage, 'getItem').mockResolvedValue(JSON.stringify(cached));
  const save = jest.spyOn(storage, 'setItem').mockResolvedValue(undefined);
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  fetch.mockResolvedValueOnce(new Response(JSON.stringify(updated), { headers: { ETag: '"new"' } }));
  try {
    const view = await renderHook(() => useWeather(true, true, here, true));
    expect(view.result.current?.created).toBe(now);
    expect(save).toHaveBeenCalledWith('weather:sweden:v2', JSON.stringify({
      forecast: updated, grid: cached.grid, etag: '"new"',
    }));
    await act(async () => { await jest.advanceTimersByTimeAsync(31_000); });
    expect(view.result.current?.at(Date.now())).toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(1);
    await view.unmount();
  } finally {
    read.mockRestore();
    save.mockRestore();
    jest.useRealTimers();
  }
});

it('keeps arrival temperature, peak gusts and rain only while they overlap the remaining trip', () => {
  const plane = (n: number) => Buffer.from([0,n,2]).toString('base64');
  const data = fixture((h, p) => h === 1 ? [undefined, undefined, undefined, 16, 36, 0][p] : undefined);
  const f = localForecast(data, here)!;
  const prayer = start + 1.25*HOUR;
  expect(f.journey(prayer)).toMatchObject({
    temperature: -3, icon: 'rain', probability: 70, amount: 0.5, wind: 8, gust: 18,
  });
  expect(f.journey(prayer, start + HOUR)).toEqual(f.at(prayer));
  expect(f.journey(prayer, prayer + 1)).toBeUndefined();
  data.forecast.blocks[2] = plane(255);
  expect(localForecast(data, here)?.journey(prayer)).toMatchObject({ icon: 'rain', probability: 10, amount: 0.5 });
});

it('rejects malformed or truncated forecast data before using it', async () => {
  const bundle = fixture();
  expect(validBundle(null, start)).toBe(false);
  expect(validBundle({ ...bundle, grid: { points: {} } }, start)).toBe(false);
  expect(validBundle({ ...bundle, etag: 'a\nb' }, start)).toBe(false);
  bundle.forecast.blocks[2] = 'YQ==';
  expect(validBundle(bundle, start)).toBe(false);
  bundle.forecast.blocks[2] = Buffer.from([0,151,1]).toString('base64');
  expect(localForecast(bundle, here)?.at(start)?.probability).toBeUndefined();
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  fetch.mockResolvedValueOnce(new Response('null'));
  expect(await refresh(undefined, new AbortController().signal)).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('reuses a checked forecast across brief locks without postponing its original refresh', async () => {
  jest.useFakeTimers({ now: start });
  const read = jest.spyOn(storage, 'getItem').mockResolvedValue(JSON.stringify(fixture()));
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  fetch.mockResolvedValueOnce({ status: 304 } as Response).mockResolvedValueOnce({ status: 304 } as Response);
  try {
    const view = await renderHook((active: boolean) => useWeather(true, active, here, true), { initialProps: true });
    await view.rerender(false);
    await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
    await view.rerender(true);
    expect(view.result.current?.at(Date.now())).toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => { await jest.advanceTimersByTimeAsync(HOUR - 60_000); });
    expect(fetch).toHaveBeenCalledTimes(2);
    await view.unmount();
  } finally {
    read.mockRestore();
    jest.useRealTimers();
  }
});

it('does not revert to an older run after a disk write failure and resume', async () => {
  jest.useFakeTimers();
  const old = fixture();
  const now = Date.now();
  old.forecast.start = old.forecast.created = now - HOUR;
  const read = jest.spyOn(storage, 'getItem').mockResolvedValue(JSON.stringify(old));
  const save = jest.spyOn(storage, 'setItem').mockRejectedValue(new Error('disk full'));
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({ ...old.forecast, created: now }), { headers: { ETag: '"fresh"' } }))
    .mockResolvedValueOnce(new Response(JSON.stringify(old.forecast)));
  try {
    const view = await renderHook((active: boolean) => useWeather(true, active, here, true), { initialProps: true });
    await waitFor(() => expect(view.result.current?.created).toBe(now));
    await view.rerender(false);
    await act(async () => { await jest.advanceTimersByTimeAsync(120_000); });
    await view.rerender(true);
    expect(fetch.mock.calls[1]?.[1]?.headers).toEqual({ 'If-None-Match': '"fresh"' });
    expect(view.result.current?.created).toBe(now);
    await view.unmount();
  } finally {
    read.mockRestore();
    jest.useRealTimers();
    save.mockRestore();
  }
});

it('shares one national file between two screens, and stops when neither wants it', async () => {
  // The map and Väder are mounted together. Each with its own subscription fetched, parsed
  // and stored two megabytes twice; under the provider there is one.
  const bundle = fixture();
  bundle.forecast.start = bundle.forecast.created = Date.now();
  const cached = jest.spyOn(storage, 'getItem').mockResolvedValue(JSON.stringify(bundle));
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  fetch.mockRejectedValue(new Error('offline'));
  try {
    const north = { latitude: 66, longitude: 20 };
    const view = await renderHook(
      ({ map, screen }: { map: boolean; screen: boolean }) => [useWeather(map, true, here), useWeather(screen, true, north, true)],
      { initialProps: { map: true, screen: true }, wrapper: WeatherProvider },
    );
    await waitFor(() => expect(view.result.current[0]?.at(Date.now())?.temperature).toBe(-4));
    // The same file, matched to each screen's own place.
    expect(view.result.current[1]?.at(Date.now())?.temperature).toBe(-63);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(cached).toHaveBeenCalledTimes(1);
    // One screen leaving changes nothing for the other, and asks for nothing new.
    await view.rerender({ map: true, screen: false });
    expect(view.result.current[0]?.at(Date.now())?.temperature).toBe(-4);
    expect(view.result.current[1]).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
    // With nobody asking, nothing is shown from it.
    await view.rerender({ map: false, screen: false });
    expect(view.result.current).toEqual([undefined, undefined]);
    await view.unmount();
  } finally {
    cached.mockRestore();
    fetch.mockReset();
  }
});

/** A run of the given age on disk, a server to answer for it, and a clock to move. */
function served(age: number) {
  const bundle = fixture();
  jest.useFakeTimers({ now: start + age });
  const read = jest.spyOn(storage, 'getItem').mockResolvedValue(age < 6 * HOUR ? JSON.stringify(bundle) : null);
  const fetch = jest.mocked(global.fetch);
  fetch.mockReset();
  return {
    fetch, bundle,
    pass: (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); }),
    done: () => { read.mockRestore(); fetch.mockReset(); },
  };
}
afterEach(() => { jest.useRealTimers(); });

it('uses a run up to three hours old for the map, and asks the server for Väder', async () => {
  const { fetch, pass, done } = served(2 * HOUR);
  fetch.mockResolvedValue({ status: 304 } as Response);
  const view = await renderHook(
    (screen: boolean) => [useWeather(true, true, here), useWeather(screen, screen, here, true)],
    { initialProps: false, wrapper: WeatherProvider },
  );
  await pass(0);
  expect(view.result.current[0]).toBeDefined();
  expect(fetch).not.toHaveBeenCalled();
  await view.rerender(true);
  await pass(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  // Back on the map: the check just made stands, and the next is an hour from it.
  await view.rerender(false);
  await pass(HOUR - 1);
  expect(fetch).toHaveBeenCalledTimes(1);
  await pass(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  await view.unmount();
  done();
});

it('fetches for a map left open when its run is three hours old', async () => {
  const { fetch, pass, done } = served(2 * HOUR);
  fetch.mockResolvedValue({ status: 304 } as Response);
  const view = await renderHook(() => useWeather(true, true, here));
  await pass(HOUR - 1);
  expect(fetch).not.toHaveBeenCalled();
  await pass(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  await view.unmount();
  done();
});

it('retries a failed request soon, then ever more seldom', async () => {
  const { fetch, bundle, pass, done } = served(6 * HOUR);
  fetch.mockRejectedValue(new Error('offline'));
  const view = await renderHook(() => useWeather(true, true, here));
  await pass(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  for (const [i, wait] of [15_000, 60_000, 180_000, 600_000].entries()) {
    await pass(wait - 1);
    expect(fetch).toHaveBeenCalledTimes(i + 1);
    await pass(1);
    expect(fetch).toHaveBeenCalledTimes(i + 2);
  }
  // A server error is a failure like any other, and the answer after it is used.
  fetch.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
    .mockImplementationOnce(async () => new Response(JSON.stringify({ ...bundle.forecast, start: Date.now(), created: Date.now() })))
    .mockResolvedValueOnce(new Response(JSON.stringify(bundle.grid)));
  await pass(600_000);
  expect(view.result.current).toBeUndefined();
  await pass(600_000);
  expect(view.result.current?.at(Date.now())).toBeDefined();
  await view.unmount();
  done();
});

it('retries when the network returns, once, and only a request that failed', async () => {
  const { fetch, pass, done } = served(HOUR);
  const listen = jest.mocked(addNetworkStateListener);
  let report: (event: NetworkStateEvent) => void = () => {};
  const remove = jest.fn();
  listen.mockImplementation(listener => { report = listener; return { remove }; });
  fetch.mockRejectedValue(new Error('offline'));
  const view = await renderHook(() => useWeather(true, true, here, true));
  await pass(0);
  report({ isInternetReachable: false });
  await pass(5000);
  expect(fetch).toHaveBeenCalledTimes(1);
  report({ isInternetReachable: true });
  await pass(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  // Android repeats the state with every change of signal.
  report({ isInternetReachable: true });
  await pass(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  // The retry took the first one's place: the schedule starts again from here.
  fetch.mockResolvedValue({ status: 304 } as Response);
  await pass(15_000);
  expect(fetch).toHaveBeenCalledTimes(3);
  report({ isInternetReachable: false });
  report({ isInternetReachable: true });
  await pass(0);
  expect(fetch).toHaveBeenCalledTimes(3);
  await view.unmount();
  expect(remove).toHaveBeenCalled();
  listen.mockImplementation(() => ({ remove: jest.fn() }));
  done();
});

// On a slow connection one limit of 30 s for both files was never enough, and every retry
// started the national file from the beginning.
it('gives each of the two files its own time to arrive on a slow connection', async () => {
  jest.useFakeTimers({ now: start });
  const {forecast, grid} = fixture();
  const read = jest.spyOn(storage, 'getItem').mockResolvedValue(null);
  const save = jest.spyOn(storage, 'setItem').mockResolvedValue(undefined);
  const after = (ms: number, value: unknown) => (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response(JSON.stringify(value))), ms);
      init?.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')); });
    });
  const fetch = jest.mocked(global.fetch);
  fetch.mockClear();
  fetch.mockImplementationOnce(after(60_000, forecast))
    .mockImplementationOnce(after(60_000, grid));
  try {
    const view = await renderHook(() => useWeather(true, true, here, true));
    await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
    await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
    expect(view.result.current?.at(Date.now())).toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(2);
    await view.unmount();
  } finally {
    read.mockRestore();
    save.mockRestore();
    jest.useRealTimers();
  }
});
