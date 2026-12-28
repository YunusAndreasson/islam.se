import { describe, expect, it } from "vitest";
import { decodeScreenConfig, normalizeClockTime, screenView } from "./screen-config";
import { screenHero, screenSchedule } from "./screen-schedule";

const north = "ort=kiruna&ortnamn=Kiruna&lat=67.85&lon=20.22";
function at(hash: string, instant: string) {
	const { config } = decodeScreenConfig(hash);
	const now = new Date(instant);
	const schedule = screenSchedule(config, now);
	return screenHero(schedule, +now, config.quietMinutes);
}

describe("mosque wall across calendar boundaries", () => {
	it("counts down to the khutba and holds Friday during the configured window", () => {
		const friday = "jumua=13:00";
		const before = at(friday, "2026-12-18T11:50:00+01:00");
		expect(before?.targetMs).toBe(Date.parse("2026-12-18T13:00:00+01:00"));
		expect(at(friday, "2026-12-18T13:01:00+01:00")).toMatchObject({
			key: "dhuhr",
			phase: "praying",
		});
		expect(at(friday, "2026-12-19T13:01:00+01:00")?.event.friday).toBe(false);
	});
	it("keeps the previous evening after midnight", () => {
		const before = at(north, "2026-06-21T23:59:00+02:00");
		const after = at(north, "2026-06-22T00:01:00+02:00");
		expect(after).toMatchObject({ key: "maghrib", phase: "iqama", targetMs: before?.targetMs });
		expect(at(north, "2026-06-22T00:15:00+02:00")?.key).toBe("isha");
	});
	it("uses a real next event when tomorrow has no Fajr", () => {
		const hero = at(`${north}&polar=unresolved`, "2026-06-21T21:00:00+02:00");
		expect(hero?.event.day).toBe(1);
		expect(Number.isFinite(hero?.targetMs)).toBe(true);
	});
	it("suppresses impossible congregations", () => {
		for (const [hash, date] of [
			[north, "2026-06-21"],
			["iq=@05:00-15-15-5-15", "2026-12-20"],
		] as const) {
			const { config } = decodeScreenConfig(hash);
			const state = screenSchedule(config, new Date(date));
			expect(state.events.find((e) => e.day === 0 && e.key === "fajr")).toMatchObject({
				conflict: true,
				iqama: null,
			});
		}
	});
	it("keeps a late fixed Isha on the following civil day", () => {
		expect(at("iq=15-15-15-5-@00:30", "2026-12-20T00:01:00+01:00")).toMatchObject({
			key: "isha",
			phase: "iqama",
		});
	});
	it("flags broken wall links before storage", () => {
		for (const hash of [
			"ort=goteborg",
			"ort=stockholm&iq=abc",
			"tyst=90",
			"metod=Pluto",
			"jumua=25:61",
			"vy=invalid",
			"junk",
		]) {
			expect(decodeScreenConfig(hash).issues.length, hash).toBeGreaterThan(0);
		}
		expect(decodeScreenConfig(`${north}&vy=stor`).issues).toEqual([]);
		expect(screenView("#ort=stockholm&vy=stor")).toBe("stor");
		expect(normalizeClockTime("21.00")).toBe("21:00");
	});
});
