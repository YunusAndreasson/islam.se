import { expect, it } from '@jest/globals';

import { gregorianToJDN, islamicToJDN, jdnToGregorian, jdnToIslamic } from './hijri';

// The reference the site reads (apps/web/src/lib/markesdagar.ts), from the platform itself.
const reference = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
  year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC',
});
const hijriOf = (jdn: number) => {
  const { year, month, day } = jdnToGregorian(jdn);
  const parts = reference.formatToParts(new Date(Date.UTC(year, month - 1, day, 12)));
  const n = (type: string) => Number.parseInt(parts.find((p) => p.type === type)!.value, 10);
  return { year: n('year'), month: n('month'), day: n('day') };
};

it('begins every month from 1300 to 1600 on the day Umm al-Qura does', () => {
  for (let year = 1300; year <= 1600; year++) {
    for (let month = 1; month <= 12; month++) {
      expect(hijriOf(islamicToJDN(year, month, 1))).toEqual({ year, month, day: 1 });
    }
  }
});

it('gives the site\'s date on every day of the years people look at', () => {
  const last = gregorianToJDN(2032, 1, 1);
  for (let jdn = gregorianToJDN(2024, 1, 1); jdn < last; jdn++) expect(jdnToIslamic(jdn)).toEqual(hijriOf(jdn));
});

// The two dates that were a day late in the app and right on the site.
it('puts both feasts of 1448 where islam.se does', () => {
  expect(jdnToIslamic(gregorianToJDN(2027, 3, 9))).toEqual({ year: 1448, month: 10, day: 1 });
  expect(jdnToIslamic(gregorianToJDN(2027, 5, 16))).toEqual({ year: 1448, month: 12, day: 10 });
});

// The tabular calendar takes over outside the table. A gap or an overlap there would give a
// month of 28 or 31 days.
it('meets the tabular calendar without a seam', () => {
  for (const [year, month] of [[1299, 12], [1600, 12]] as const) {
    const end = islamicToJDN(year + 1, 1, 1);
    expect([29, 30]).toContain(end - islamicToJDN(year, month, 1));
    expect(jdnToIslamic(end)).toEqual({ year: year + 1, month: 1, day: 1 });
    expect(jdnToIslamic(end - 1)).toMatchObject({ year, month: 12 });
  }
});
