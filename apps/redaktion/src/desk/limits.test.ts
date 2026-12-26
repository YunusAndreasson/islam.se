import { describe, expect, it } from "vitest";
import { isAway, isUsageLimit, limitResetsAt, nightBuildNear, tryAgainAt } from "./limits.ts";

const now = Date.parse("2026-12-23T21:10:00Z");
const at = (error: string) => new Date(limitResetsAt(error, now)).toISOString();

describe("a network that comes and goes", () => {
	it("is told from a real failure", () => {
		expect(
			isAway("API Error: Can't reach the API server — check your internet or DNS (EAI_AGAIN)"),
		).toBe(true);
		expect(isAway("API Error: 529 Overloaded")).toBe(true);
		expect(isAway("Fact-check gate failed: revise at 5.03/10")).toBe(false);
		expect(isAway("Ibn Kathīr 2:503 could not be found")).toBe(false);
	});
	it("is given longer each time, and not for ever", () => {
		expect([0, 1, 5, 6].map((n) => tryAgainAt(n, 0))).toEqual([180_000, 360_000, 5_760_000, null]);
	});
});

describe("usage limits", () => {
	it("knows a limit from any other failure", () => {
		expect(isUsageLimit("You've hit your session limit · resets 3am (Europe/Stockholm)")).toBe(
			true,
		);
		expect(isUsageLimit("Codex rate or usage limit reached")).toBe(true);
		expect(isUsageLimit("Fact-check gate failed: revise at 7/10")).toBe(false);
	});
	it("reads a clock time in the zone it names, tomorrow when it has passed", () => {
		expect(at("You've hit your session limit · resets 11:45pm (Europe/Stockholm)")).toBe(
			"2026-12-23T22:48:00.000Z",
		);
		expect(at("You've hit your session limit · resets 3am (Europe/Stockholm)")).toBe(
			"2026-12-24T02:03:00.000Z",
		);
	});
	it("reads a date, over the new year too", () => {
		expect(at("You've hit your weekly limit · resets Dec 28 at 9am (Europe/Stockholm)")).toBe(
			"2026-12-28T08:03:00.000Z",
		);
		expect(at("You've hit your weekly limit · resets Jan 2, 9am (UTC)")).toBe(
			"2027-01-02T09:03:00.000Z",
		);
	});
	it("reads an epoch and a waiting time", () => {
		expect(at("Claude AI usage limit reached|1766530800")).toBe(
			new Date(1766530800000 + 180000).toISOString(),
		);
		expect(at("usage limit: try again in 2 hours 5 minutes")).toBe("2026-12-23T23:18:00.000Z");
	});
	it("asks again in half an hour when no time is given", () => {
		expect(at("Codex rate or usage limit reached")).toBe("2026-12-23T21:40:00.000Z");
	});
});

it("keeps long jobs away from the nightly build, winter and summer", () => {
	const at = (iso: string) => nightBuildNear(Date.parse(iso));
	expect([
		at("2026-12-24T21:59:00Z"),
		at("2026-12-24T22:00:00Z"),
		at("2026-12-25T00:59:00Z"),
		at("2026-12-25T01:00:00Z"),
	]).toEqual([false, true, true, false]);
	expect([at("2027-06-24T21:00:00Z"), at("2027-06-25T00:00:00Z")]).toEqual([true, false]);
});
