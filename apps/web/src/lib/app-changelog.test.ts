import { describe, expect, it } from "vitest";
import changelog from "../data/app-changelog.json";

// The file is written by the release script; this is what /app/andringar/ relies on.
describe("app changelog", () => {
	const versions = changelog.map((release) => release.version);

	it("lists versions newest first, none twice", () => {
		const newestFirst = [...versions].sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
		expect(versions).toEqual(newestFirst);
		expect(new Set(versions).size).toBe(versions.length);
	});

	it("dates every release as YYYY-MM or YYYY-MM-DD", () => {
		for (const { date } of changelog) expect(date).toMatch(/^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/);
	});
});
