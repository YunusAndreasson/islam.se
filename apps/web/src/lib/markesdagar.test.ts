import { describe, expect, it } from "vitest";
import { gregorianToHijri, hijriDays, hijriLabel, learnHijri, untilLabel } from "./markesdagar";

describe("hijriLabel", () => {
	it("names the Umm al-Qura day with the site's own spelling", () => {
		// 19 August 2026 fell in Rabīʿ al-awwal 1448. The diacritics are the point:
		// the label is rendered beside the Gregorian date on 2 128 city pages, and a
		// bare ASCII "Rabi al-awwal" would read as a different house than the rest of
		// the site — /det-islamiska-aret spells every month this way.
		expect(hijriLabel(new Date("2026-08-19T12:00:00Z"))).toBe("6 Rabīʿ al-awwal 1448");
	});

	it("reads its instant in UTC, so a Swedish-night Date names the day before", () => {
		// This is the trap the nightly rebuild walks into: it runs at 01:30 Europe/
		// Stockholm, which is still the previous day in UTC. A caller that passes
		// `new Date()` there would stamp every prayer-time page with yesterday's Hijri
		// date. Callers must pass noon UTC of the intended Swedish day — see the
		// `todayIso` usage in src/pages/bonetider/[stad].astro.
		const swedishNight = new Date("2026-08-19T01:30:00+02:00"); // 2026-08-18T23:30Z
		expect(hijriLabel(swedishNight)).toBe("5 Rabīʿ al-awwal 1448");
		expect(hijriLabel(new Date("2026-08-19T12:00:00Z"))).toBe("6 Rabīʿ al-awwal 1448");
	});

	it("crosses a Hijri month boundary without drifting", () => {
		// Ramaḍān 1448 begins 8 February 2027 by Umm al-Qura — the date the whole
		// /det-islamiska-aret table and the coming ramadan pages hang on.
		expect(hijriLabel(new Date("2027-02-08T12:00:00Z"))).toBe("1 Ramaḍān 1448");
		expect(hijriLabel(new Date("2027-02-07T12:00:00Z"))).toBe("30 Shaʿbān 1448");
	});
});

// The rail counts down to the next observance. It must never count up, never say
// »om 0 dagar«, and must say »pågår« through a period such as Ramadan rather than
// falling silent on its second day.
describe("untilLabel", () => {
	it("counts calendar days to a coming observance", () => {
		expect(untilLabel("2027-02-08", "2027-03-08", "2026-09-25")).toBe("om 136 dagar");
		expect(untilLabel("2027-03-09", undefined, "2027-03-08")).toBe("i morgon");
		expect(untilLabel("2027-03-09", "2027-03-09", "2027-03-09")).toBe("i dag");
	});

	it("says a period is under way from its second day to its last", () => {
		expect(untilLabel("2027-02-08", "2027-03-08", "2027-02-20")).toBe("pågår");
		expect(untilLabel("2027-02-08", "2027-03-08", "2027-03-08")).toBe("pågår");
	});

	it("says nothing once an observance is over", () => {
		expect(untilLabel("2027-02-08", "2027-03-08", "2027-03-09")).toBe("");
		expect(untilLabel("2027-03-09", "2027-03-09", "2027-03-10")).toBe("");
	});
});

// The front page carries the days around its build, so that it need not ask the browser's
// calendars. What it carries must be read back, and a day outside it worked out as before.
describe("hijriDays and learnHijri", () => {
	it("gives back the days it wrote", () => {
		const first = new Date("2027-02-06T12:00:00Z");
		const written = hijriDays(first, 4);
		expect(written.split(" ")).toHaveLength(4);
		expect(written).toContain("2027-02-08=1448-9-1");
		// A date no calendar gives, to see that the page's own is the one read.
		learnHijri("2027-02-20=1400-1-2");
		expect(gregorianToHijri(new Date("2027-02-20T12:00:00Z"))).toEqual({ y: 1400, m: 1, d: 2 });
		learnHijri(written);
		expect(hijriLabel(new Date("2027-02-08T12:00:00Z"))).toBe("1 Ramaḍān 1448");
		expect(hijriLabel(new Date("2027-02-10T12:00:00Z"))).toBe("3 Ramaḍān 1448");
	});

	it("takes a page without any", () => {
		expect(() => learnHijri(undefined)).not.toThrow();
	});
});
