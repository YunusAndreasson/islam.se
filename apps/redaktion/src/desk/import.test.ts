import { beforeEach, expect, it } from "vitest";
import { type Db, migrateDb, openDb } from "../db/client.ts";
import { cases, rules } from "../db/schema.ts";
import { type ImportFile, importLessons } from "./import.ts";
import { rulesFor, sourcesOf } from "./lessons.ts";

let db: Db;
beforeEach(() => {
	db = openDb(":memory:");
	migrateDb(db);
});
const file: ImportFile = {
	cases: [
		{
			ref: "a",
			source: "import",
			slug: "x",
			kind: "swedish",
			quote: "en sträng gräns",
			comment: "Ingen säger så.",
		},
		{
			source: "harvest",
			slug: "x",
			kind: "swedish",
			before: "höll efter",
			after: "riktade sig mot",
		},
	],
	rules: [
		{
			rule: "Gränser är tydliga.",
			kind: "swedish",
			check: "code",
			pattern: "sträng gräns",
			cases: ["a"],
		},
	],
	positions: [{ topic: "Gaza", position: "Det är ett folkmord.", reason: "Fynden är namngivna." }],
};

it("brings old lessons in as proposals, once", () => {
	expect(importLessons(db, file)).toEqual({ cases: 2, rules: 1, positions: 1 });
	expect(importLessons(db, file)).toEqual({ cases: 0, rules: 0, positions: 0 });
	const rule = db.select().from(rules).get();
	expect(rule?.status).toBe("proposed");
	expect(rulesFor(db, { type: "natur" })).toEqual([]);
	expect(sourcesOf(db, rule?.id ?? 0).map((c) => c.comment)).toEqual(["Ingen säger så."]);
	expect(db.select().from(cases).all().at(1)?.quote).toBe("höll efter");
});
it("refuses a file with a broken pattern or an unknown case, and leaves nothing behind", () => {
	const rule = {
		rule: "R",
		kind: "swedish" as const,
		check: "code" as const,
		pattern: "(",
		cases: [],
	};
	expect(() => importLessons(db, { ...file, rules: [rule] })).toThrow("Not a regular expression");
	expect(() =>
		importLessons(db, { ...file, rules: [{ ...rule, pattern: "a", cases: ["zz"] }] }),
	).toThrow("zz");
	expect(db.select().from(cases).all()).toEqual([]);
});
