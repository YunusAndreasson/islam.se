import { describe, expect, it } from '@jest/globals';

import { DEFAULT_COORDS } from '@/lib/settings/types';
import { resolveLocation } from './resolve';

const GOTHENBURG = { name: 'Göteborg', latitude: 57.7089, longitude: 11.9746 };
const KIRUNA_FIX = { latitude: 67.8558, longitude: 20.2253 };

describe('resolveLocation', () => {
  it('manual mode uses the chosen location verbatim, labelled by its name', () => {
    const r = resolveLocation('manual', GOTHENBURG, null);
    expect(r.source).toBe('manual');
    expect(r.coords).toEqual({ latitude: GOTHENBURG.latitude, longitude: GOTHENBURG.longitude });
    expect(r.label).toBe('Göteborg');
    // The snapped tätort drives the map marker — always a real place from the dataset.
    expect(r.place).not.toBeNull();
    expect(r.place?.name.length).toBeGreaterThan(0);
  });

  it('manual mode with no saved city falls back to Stockholm (still manual source)', () => {
    const r = resolveLocation('manual', null, null);
    expect(r.source).toBe('manual');
    expect(r.coords).toEqual({
      latitude: DEFAULT_COORDS.latitude,
      longitude: DEFAULT_COORDS.longitude,
    });
    expect(r.label).toBe('Stockholm');
  });

  it('gps mode uses the raw fix for the maths but labels it by the nearest tätort', () => {
    const r = resolveLocation('gps', null, KIRUNA_FIX);
    expect(r.source).toBe('gps');
    // Raw precision is preserved (prayer times drift seconds per km) — NOT snapped.
    expect(r.coords).toEqual(KIRUNA_FIX);
    // Label is a human place name, not the bare coordinate.
    expect(r.label).toBe(r.place?.name);
    expect(r.label.length).toBeGreaterThan(0);
  });

  it('does not mislabel a far-away GPS fix as the nearest Swedish city', () => {
    const california = { latitude: 37.4219983, longitude: -122.084 };
    const r = resolveLocation('gps', null, california);

    expect(r.source).toBe('gps');
    expect(r.coords).toEqual(california);
    expect(r.label).toBe('Din plats');
    expect(r.place).toBeNull();
  });

  it('names a town only when the reader is by it, on either side of the border', () => {
    const at = (latitude: number, longitude: number) => resolveLocation('gps', null, { latitude, longitude });
    // Oslo read as Högsäter (69 km) and Copenhagen as Barsebäckshamn (23 km across the water).
    for (const abroad of [at(59.913, 10.752), at(55.676, 12.568)]) {
      expect(abroad).toMatchObject({ label: 'Din plats', place: null });
    }
    // Ten kilometres south of Kiruna is still Kiruna.
    expect(at(KIRUNA_FIX.latitude - 0.09, KIRUNA_FIX.longitude).label).toBe('Kiruna');
  });

  it('gps mode with no fix yet renders Stockholm, flagged as the default standard', () => {
    const r = resolveLocation('gps', null, null);
    expect(r.source).toBe('default');
    expect(r.coords).toEqual({
      latitude: DEFAULT_COORDS.latitude,
      longitude: DEFAULT_COORDS.longitude,
    });
    // The "(standard)" suffix is what tells the user no real fix is in yet.
    expect(r.label).toBe('Stockholm (standard)');
  });

  it('manual location takes precedence over an available GPS fix', () => {
    // A saved manual city must win even when a GPS coordinate is also present —
    // otherwise switching to manual mode would be silently ignored by the widget.
    const r = resolveLocation('manual', GOTHENBURG, KIRUNA_FIX);
    expect(r.source).toBe('manual');
    expect(r.coords.latitude).toBe(GOTHENBURG.latitude);
  });

  it('rejects a malformed GPS fix and falls back honestly to the default', () => {
    const r = resolveLocation('gps', null, { latitude: Number.NaN, longitude: 18 });
    expect(r.source).toBe('default');
    expect(r.coords).toEqual({
      latitude: DEFAULT_COORDS.latitude,
      longitude: DEFAULT_COORDS.longitude,
    });
    expect(r.label).toBe('Stockholm (standard)');
  });

  it('rejects corrupt manual coordinates instead of snapping them to an arbitrary place', () => {
    const r = resolveLocation(
      'manual',
      { name: 'Corrupt', latitude: 200, longitude: 18 },
      null,
    );
    expect(r.coords).toEqual({
      latitude: DEFAULT_COORDS.latitude,
      longitude: DEFAULT_COORDS.longitude,
    });
    expect(r.label).toBe('Stockholm');
  });
});
