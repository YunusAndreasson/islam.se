import { gregorianToHijri } from "../markesdagar";
import { computePrayerTimes, dateForStockholmDay, stockholmDateParts } from "./prayer-times";
import type { PrayerSettings } from "./settings";

/** Keep planning dates tied to the place's calendar day, including DST changes. */
export function cityPlanning(
	location: { latitude: number; longitude: number },
	now: Date,
	settings: PrayerSettings,
) {
	const { year, month, day } = stockholmDateParts(now);
	const tomorrow = dateForStockholmDay(year, month, day + 1);
	const hijri = gregorianToHijri(dateForStockholmDay(year, month, day + settings.hijriOffset));
	return {
		tomorrow,
		times: computePrayerTimes(location, tomorrow, settings),
		isRamadan: hijri.m === 9,
		today: computePrayerTimes(location, now, settings),
	};
}
