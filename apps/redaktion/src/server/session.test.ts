import { describe, expect, it } from "vitest";
import {
	hashPassword,
	hasSession,
	lock,
	pageAsked,
	passwordMatches,
	sessionCookie,
	Throttle,
} from "./session.ts";

const secret = "x".repeat(40);

describe("the lock", () => {
	it("leads on to a page of its own and nowhere else", () => {
		expect(pageAsked("/essays/3?a=b")).toBe("/essays/3?a=b");
		for (const to of [
			undefined,
			"",
			"essays",
			"https://example.com/",
			"//example.com/x",
			"/\\example.com",
			"/.//example.com",
			"/\t/example.com",
			"/login?again=wrong",
		])
			expect(pageAsked(to), String(to)).toBe("/");
	});
	it("accepts the password and nothing else", () => {
		const stored = hashPassword("rätt lösenord");
		expect(passwordMatches("rätt lösenord", stored)).toBe(true);
		expect(passwordMatches("fel", stored)).toBe(false);
		expect(passwordMatches("", "")).toBe(false);
	});
	it("refuses a cookie that is changed, signed with another key or too old", () => {
		const cookie = sessionCookie(secret, 0).split(";")[0] ?? "";
		expect(hasSession(`a=b; ${cookie}`, secret, 1000)).toBe(true);
		expect(hasSession(cookie, "y".repeat(40), 1000)).toBe(false);
		expect(hasSession(cookie.replace("=2", "=9"), secret, 1000)).toBe(false);
		expect(hasSession(cookie, secret, 31 * 86_400_000)).toBe(false);
		expect(hasSession(null, secret)).toBe(false);
	});
	it("never runs open in production", () => {
		expect(() => lock({ NODE_ENV: "production" })).toThrow();
		expect(() =>
			lock({ NODE_ENV: "production", REDAKTION_PASSWORD_HASH: "a:b", REDAKTION_SECRET: "short" }),
		).toThrow();
		expect(lock({})).toBeNull();
	});
	it("closes after ten misses and opens again", () => {
		const t = new Throttle();
		for (let i = 0; i < 10; i++) t.miss(0);
		expect(t.closed(1000)).toBe(true);
		expect(t.closed(16 * 60_000)).toBe(false);
	});
});
