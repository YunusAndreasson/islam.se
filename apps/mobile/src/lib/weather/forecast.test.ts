import { formatTime } from '../prayer-times';
import { hourlyForecast } from './hourly';
import { expect, it, jest } from '@jest/globals';
import { storage } from '@/lib/storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { type Bundle, HOUR, localForecast, symbol, validBundle } from './forecast';
import { refresh, useWeather } from './useWeather';

const start = Date.UTC(2026, 9, 25, 0); // repeated local hour in Stockholm
const here = { latitude: 59.33, longitude: 18.07 };
function fixture(): Bundle {
  const blocks: string[] = [];
  for (let h = 0; h < 48; h++) {
    for (const n of [h === 0 ? 120 : 128, h === 0 ? 19 : 1, h === 0 ? 70 : 10, 8, 24, 5]) {
      blocks.push(Buffer.from([0, n, 2]).toString('base64'));
    }
  }
  return {
    forecast: { start, created: start, id: 'a'.repeat(20), blocks },
    grid: { points: [[17,59],[18.07,59.33],[20,66]], outline: [[[10,55],[25,55],[25,70],[10,70]]] },
    etag: '"test"',
  };
}

it('matches hourly intervals in UTC and looks back across the hour for the walk', () => {
  const local = localForecast(fixture(), here)!;
  expect(local.at(start + HOUR)).toMatchObject({ temperature: -4, icon: 'rain', probability: 70, wind: 4, gust: 12, amount: 0.5 });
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
    'sunny','cloudDay','cloudDay','cloudDay','cloudy','cloudy','fog',
    'rain','rain','rain','storm','sleet','sleet','sleet','snow','snow','snow',
    'rain','rain','rain','storm','sleet','sleet','sleet','snow','snow','snow',
  ]);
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
  const base = 'https://islam.se/api/weather/v1/';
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
    const view = await renderHook((point: typeof here) => useWeather(true, true, point), { initialProps: here });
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
    const view = await renderHook(() => useWeather(true, true, here));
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
    const view = await renderHook(() => useWeather(true, true, here));
    expect(view.result.current?.created).toBe(now);
    expect(save).toHaveBeenCalledWith('weather:sweden:v1', JSON.stringify({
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
  const data = fixture();
  const plane = (n: number) => Buffer.from([0,n,2]).toString('base64');
  data.forecast.blocks[9] = plane(16);
  data.forecast.blocks[10] = plane(36);
  data.forecast.blocks[11] = plane(0);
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
    const view = await renderHook((active: boolean) => useWeather(true, active, here), { initialProps: true });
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
    const view = await renderHook((active: boolean) => useWeather(true, active, here), { initialProps: true });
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
