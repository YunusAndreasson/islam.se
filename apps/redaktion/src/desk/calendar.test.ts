import { expect, it } from "vitest";
import { comingDates } from "./calendar.ts";

it("finds the coming days in both calendars", () => {
	const dates = comingDates(Date.parse("2026-12-24T00:00:00Z"));
	expect(dates.map((d) => `${d.date} ${d.what}`)).toEqual([
		"2027-01-06 Epiphany (trettondagen)",
		"2027-01-27 Holocaust Remembrance Day",
		"2027-02-06 Sami national day",
		"2027-02-08 Ramadan begins, by the Umm al-Qura calendar",
		"2027-02-28 The last ten nights of Ramadan begin, by the Umm al-Qura calendar",
		"2027-03-08 International Women's Day",
		"2027-03-09 Eid al-fitr, by the Umm al-Qura calendar",
	]);
});
