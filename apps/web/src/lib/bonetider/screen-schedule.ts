import { type HeroMoment, heroAt } from "./kiosk";
import {
	computePrayerTimes,
	dateForStockholmDay,
	formatTime,
	PRAYER_ORDER,
	type PrayerKey,
	stockholmDateParts,
	stockholmDayKey,
	TIME_ZONE,
} from "./prayer-times";
import { resolveIqama, type ScreenConfig } from "./screen-config";

export interface ScreenEvent {
	key: PrayerKey;
	day: number;
	adhan: Date;
	iqama: Date | null;
	friday: boolean;
	conflict: boolean;
}

function congregation(
	config: ScreenConfig,
	key: PrayerKey,
	date: Date,
	tomorrow: Date,
	adhan: Date,
	end: Date,
) {
	const friday = key === "dhuhr" && date.getUTCDay() === 5 && !!config.jumua;
	const rule = friday
		? { at: config.jumua, offset: 0 }
		: key === "sunrise"
			? null
			: config.iqama[key];

	let iqama = rule ? resolveIqama(rule, adhan, TIME_ZONE) : null;

	// Adhan can retain fractional seconds. Compare the minutes actually displayed.
	const startMs = Math.floor(+adhan / 60000) * 60000;
	if (
		key === "isha" &&
		rule?.at &&
		iqama &&
		+iqama < startMs &&
		stockholmDayKey(adhan) === stockholmDayKey(date)
	) {
		iqama = resolveIqama(rule, tomorrow, TIME_ZONE);
	}
	const conflict =
		!!iqama &&
		!friday &&
		(+iqama < startMs ||
			+iqama >= Math.floor(+end / 60000) * 60000 ||
			(rule?.at !== undefined && formatTime(iqama) !== rule.at));
	return { friday, iqama: conflict ? null : iqama, conflict };
}

export function screenSchedule(config: ScreenConfig, at: Date) {
	const { year, month, day } = stockholmDateParts(at);
	const location = { latitude: config.lat, longitude: config.lon, name: config.ortName };
	// A late summer evening may extend into the next civil day. The fourth
	// morning supplies the upper bound for tomorrow's last congregation.
	const dates = [-1, 0, 1, 2].map((n) => dateForStockholmDay(year, month, day + n));
	const times = dates.map((date) => computePrayerTimes(location, date, config.settings));
	const events: ScreenEvent[] = [];
	for (const [i, date] of dates.entries()) {
		const t = times[i],
			next = times[i + 1];
		const tomorrow = dates[i + 1];
		if (!(t && next && tomorrow)) continue;
		for (const [index, key] of PRAYER_ORDER.entries()) {
			const boundary = PRAYER_ORDER[index + 1];
			const end = boundary ? t[boundary] : next.fajr;
			events.push({
				key,
				day: i - 1,
				adhan: t[key],
				...congregation(config, key, date, tomorrow, t[key], end),
			});
		}
	}
	const focus = events
		.map((e) => +(e.iqama ?? e.adhan))
		.filter(Number.isFinite)
		.sort((a, b) => a - b);
	const moments = events
		.flatMap((e) => (e.iqama ? [+e.adhan, +e.iqama] : [+e.adhan]))
		.filter(Number.isFinite);
	return { key: stockholmDayKey(at), events, focus, moments };
}

export type ScreenSchedule = ReturnType<typeof screenSchedule>;
export type ScreenHero = HeroMoment<PrayerKey> & { event: ScreenEvent };

export function screenHero(state: ScreenSchedule, now: number, quiet: number): ScreenHero | null {
	for (const event of state.events) {
		const { key, adhan, iqama, friday } = event;
		// The configured khutba replaces the ordinary Dhuhr congregation on Friday.
		const start = friday && iqama ? Math.min(+adhan, +iqama) : +adhan;
		const hero = heroAt(
			now,
			[key],
			() => start,
			() => iqama?.getTime() ?? null,
			quiet,
		);
		if (hero) {
			if (friday && iqama && now <= +iqama) return { event, key, phase: "iqama", targetMs: +iqama };
			return { ...hero, event };
		}
	}
	return null;
}
