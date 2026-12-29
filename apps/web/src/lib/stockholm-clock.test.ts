import { describe, expect, it } from "vitest";
import {
	formatTime,
	stockholmDateLabel,
	stockholmDateParts,
	stockholmIsoDate,
	stockholmMonthLabel,
	stockholmWeekdayLabel,
} from "./bonetider/prayer-times";
import { stockholmClock } from "./stockholm-clock";

const timeZone = "Europe/Stockholm";
const intl = (options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat("sv-SE", { timeZone, ...options });
const HOUR = 3_600_000;

describe("the Swedish clock", () => {
	it("shows what the platform's does, every hour from 1996 to 2040", () => {
		const platform = intl({ dateStyle: "short", timeStyle: "medium" });
		const two = (n: number) => String(n).padStart(2, "0");
		const wrong: string[] = [];
		for (let t = Date.UTC(1996, 0, 1); t < Date.UTC(2041, 0, 1); t += HOUR) {
			const c = stockholmClock(new Date(t));
			const own = `${c.year}-${two(c.month + 1)}-${two(c.day)} ${two(c.hour)}:${two(c.minute)}:${two(c.second)}`;
			if (own !== platform.format(t)) wrong.push(own);
		}
		expect(wrong).toEqual([]);
		// 394,000 hours take about two seconds, and more than the usual five on a busy machine.
	}, 60_000);

	it("turns at the second the clocks change", () => {
		const spring = Date.UTC(2027, 2, 28, 1);
		expect(formatTime(new Date(spring - 1))).toBe("01:59");
		expect(formatTime(new Date(spring))).toBe("03:00");
		const autumn = Date.UTC(2027, 9, 31, 1);
		expect(formatTime(new Date(autumn - 1))).toBe("02:59");
		expect(formatTime(new Date(autumn))).toBe("02:00");
	});

	it("spells days and months as the platform does", () => {
		const long = { day: "numeric", month: "long" } as const;
		const labels = {
			short: intl(long),
			weekday: intl({ ...long, weekday: "long" }),
			full: intl({ ...long, weekday: "long", year: "numeric" }),
		};
		const time = intl({ hour: "2-digit", minute: "2-digit" });
		const weekday = intl({ weekday: "short" });
		const month = intl({ month: "long" });
		const iso = intl({ year: "numeric", month: "2-digit", day: "2-digit" });
		for (let t = Date.UTC(2026, 0, 1, 0, 37); t < Date.UTC(2028, 0, 1); t += 7 * HOUR) {
			const date = new Date(t);
			expect(formatTime(date)).toBe(time.format(date));
			expect(stockholmWeekdayLabel(date)).toBe(weekday.format(date));
			expect(stockholmIsoDate(date)).toBe(iso.format(date));
			expect(stockholmMonthLabel(date)).toBe(
				`${month.format(date)} ${stockholmDateParts(date).year}`,
			);
			for (const detail of ["short", "weekday", "full"] as const)
				expect(stockholmDateLabel(date, detail)).toBe(labels[detail].format(date));
		}
	});

	it("refuses a date that is none, as the platform does", () => {
		expect(() => stockholmIsoDate(new Date(Number.NaN))).toThrow(RangeError);
		expect(formatTime(new Date(Number.NaN))).toBe("—");
	});
});
