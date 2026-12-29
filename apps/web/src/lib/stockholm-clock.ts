/**
 * The Swedish clock without `Intl`.
 *
 * The first `Intl` formatter a page makes has the browser load its language library: 125 to
 * 155 ms of a phone's time in one piece, whichever formatter it is (measured 2026-12-29).
 * The mast writes the time of the next prayer on every page, so every first visit paid that.
 *
 * Swedish summer time follows the EU rule: from 01:00 UTC on the last Sunday of March to
 * 01:00 UTC on the last Sunday of October, in force since 1996. stockholm-clock.test.ts
 * holds this to the platform's own time zone data for the years to come, so the day the rule
 * is changed the tests say so.
 */
const HOUR = 3_600_000;

export interface StockholmClock {
	year: number;
	/** Zero-based, matching Date#getMonth(). */
	month: number;
	day: number;
	/** 0 is Sunday, matching Date#getDay(). */
	weekday: number;
	hour: number;
	minute: number;
	second: number;
}

/** 01:00 UTC on the last Sunday of a month that has 31 days. */
function lastSunday(year: number, month: number): number {
	const last = new Date(Date.UTC(year, month, 31, 1));
	return last.getTime() - last.getUTCDay() * 24 * HOUR;
}

/** What a clock and a calendar on a wall in Sweden show at an instant. */
export function stockholmClock(instant: Date): StockholmClock {
	const time = instant.getTime();
	// As the platform's formatters do.
	if (Number.isNaN(time)) throw new RangeError("Invalid time value");
	const year = instant.getUTCFullYear();
	const summer = time >= lastSunday(year, 2) && time < lastSunday(year, 9);
	const wall = new Date(time + (summer ? 2 : 1) * HOUR);
	return {
		year: wall.getUTCFullYear(),
		month: wall.getUTCMonth(),
		day: wall.getUTCDate(),
		weekday: wall.getUTCDay(),
		hour: wall.getUTCHours(),
		minute: wall.getUTCMinutes(),
		second: wall.getUTCSeconds(),
	};
}

export const SWEDISH_MONTHS = [
	"januari",
	"februari",
	"mars",
	"april",
	"maj",
	"juni",
	"juli",
	"augusti",
	"september",
	"oktober",
	"november",
	"december",
] as const;

export const SWEDISH_WEEKDAYS = [
	"söndag",
	"måndag",
	"tisdag",
	"onsdag",
	"torsdag",
	"fredag",
	"lördag",
] as const;

export const SWEDISH_WEEKDAYS_SHORT = ["sön", "mån", "tis", "ons", "tors", "fre", "lör"] as const;
