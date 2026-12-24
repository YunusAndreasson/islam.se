// Property tests for the Android widget's choice of entry. The example tests pin a spring day
// in Stockholm; these sweep the year and the country, because the boundaries that matter —
// DST nights, polar days, prayers that fall either side of midnight — move with both.
import { describe, expect, it } from '@jest/globals';
import * as fc from 'fast-check';

import type { LatLng } from '@/lib/prayer-times';
import { DEFAULT_SETTINGS } from '@/lib/settings/types';
import { buildAndroidSnapshot, selectEntry } from './android-snapshot';
import { buildPayloadAt } from './payload';

const YEAR_START = Date.UTC(2026, 0, 1);
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
/** Sweden's populated latitudes, Malmö to Kiruna. */
const place = fc.record({
  latitude: fc.double({ min: 55.4, max: 67.9, noNaN: true }),
  longitude: fc.double({ min: 11.0, max: 24.0, noNaN: true }),
});
const instant = fc.integer({ min: YEAR_START, max: YEAR_START + YEAR_MS });
/** How far past the build the widget renders: anywhere within the horizon. */
const offset = fc.double({ min: 0, max: 1, noNaN: true, maxExcluded: true });

describe('the entry the Android widget shows', () => {
  it('never counts down to a time that has already passed', async () => {
    await fc.assert(
      fc.property(place, instant, offset, (coords: LatLng, now, fraction) => {
        const snapshot = buildAndroidSnapshot(coords, DEFAULT_SETTINGS, 'Ort', now);
        const t = now + Math.floor(fraction * (snapshot.validUntilMs - now));
        const payload = selectEntry(snapshot, t)?.payload;
        for (const at of [payload?.nextAtMs, payload?.hero?.atMs]) if (at != null) expect(at).toBeGreaterThan(t);
      }),
      { numRuns: 120 },
    );
  });

  // Differential: whatever the snapshot shows at `t` is what the iOS widget — and the app's
  // dock, through the same buildPayloadAt — would show at `t`. Not a re-derivation: the two
  // paths share no code below buildPayloadAt.
  it('agrees with the payload the iOS widget would show at that instant', async () => {
    await fc.assert(
      fc.property(place, instant, offset, (coords: LatLng, now, fraction) => {
        const snapshot = buildAndroidSnapshot(coords, DEFAULT_SETTINGS, 'Ort', now);
        const t = now + Math.floor(fraction * (snapshot.validUntilMs - now));
        const shown = selectEntry(snapshot, t)!.payload;
        const direct = buildPayloadAt(coords, DEFAULT_SETTINGS, t, 'Ort');
        for (const field of ['hero', 'rows', 'note', 'nextArabic', 'nextTime', 'maghribToday', 'tomorrowFajr'] as const) {
          expect(shown[field]).toEqual(direct[field]);
        }
      }),
      { numRuns: 120 },
    );
  });
});
