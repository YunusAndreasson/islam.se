import { beforeEach, describe, expect, it } from "vitest";
import { type Db, migrateDb, openDb } from "../db/client.ts";
import { cases, essays, rules } from "../db/schema.ts";
import type { LessonProposal } from "./contracts.ts";
import {
	codeHits,
	decideRule,
	fileProposals,
	lessonBlocks,
	repeatRate,
	rulesFor,
	toBlob,
} from "./lessons.ts";
import { claim, enqueue, park, recover } from "./queue.ts";

let db: Db;
const essay = (title: string, type: "arkivfynd" | "natur" = "arkivfynd") =>
	db.insert(essays).values({ workingTitle: title, type }).returning().get();
const say = (
	essayId: number,
	quote: string,
	comment: string,
	kind: "swedish" | "good" = "swedish",
) =>
	db.insert(cases).values({ source: "comment", essayId, kind, quote, comment }).returning().get();
const proposal = (over: Partial<LessonProposal["rules"][number]>): LessonProposal => ({
	positions: [],
	rules: [
		{
			rule: "Gränser är tydliga, inte stränga.",
			exceptions: "",
			why: "Ordparet är inte svenska.",
			kind: "swedish",
			scope: "always",
			check: "code",
			pattern: "\\bsträng\\w* gräns\\w*",
			caseIds: [],
			mergesInto: null,
			...over,
		},
	],
});

beforeEach(() => {
	db = openDb(":memory:");
	migrateDb(db);
});

describe("cases", () => {
	it("keeps what was said, and lets the answer be filled in", () => {
		const c = say(essay("A").id, "en sträng gräns", "säger man inte");
		expect(() => db.update(cases).set({ comment: "ändrat" }).run()).toThrow(/word for word/);
		expect(() => db.delete(cases).run()).toThrow(/never deleted/);
		db.update(cases).set({ status: "accepted", after: "en tydlig gräns" }).run();
		expect(db.select().from(cases).get()).toMatchObject({
			id: c.id,
			comment: "säger man inte",
			status: "accepted",
		});
	});
});

describe("rules", () => {
	it("puts an »always« rule in force at once when it catches its source", () => {
		const a = essay("A");
		const c = say(a.id, "en sträng gräns mellan dem", "ordparet är fel");
		const { proposed } = fileProposals(db, a, proposal({ caseIds: [c.id] }));
		expect(rulesFor(db, a)).toHaveLength(0);
		expect(decideRule(db, proposed[0] ?? 0, { scope: "always" }).status).toBe("active");
		expect(rulesFor(db, { type: "natur" })).toHaveLength(1);
	});
	it("holds back a rule that hits a passage marked good, until told to use it anyway", () => {
		const a = essay("A");
		const c = say(a.id, "en sträng gräns", "fel");
		const good = say(a.id, "Lagen drog en sträng gräns", "bra", "good");
		const { proposed } = fileProposals(db, a, proposal({ caseIds: [c.id] }));
		const held = decideRule(db, proposed[0] ?? 0, { scope: "always" });
		expect(held).toMatchObject({ status: "proposed", replay: { falseAlarms: [good.id] } });
		expect(decideRule(db, held.id, { scope: "always", anyway: true }).status).toBe("active");
	});
	it("lets a rule for one type wait for a second essay", () => {
		const a = essay("A");
		const b = essay("B");
		const c = say(a.id, "en sträng gräns", "fel");
		const { proposed } = fileProposals(db, a, proposal({ caseIds: [c.id] }));
		const id = proposed[0] ?? 0;
		expect(decideRule(db, id, { scope: "type" }).status).toBe("waiting");
		const again = say(b.id, "stränga gränser", "samma fel");
		fileProposals(db, b, proposal({ caseIds: [again.id], mergesInto: id }));
		expect(db.select().from(rules).get()?.status).toBe("active");
		expect(rulesFor(db, a)).toHaveLength(1);
		expect(rulesFor(db, { type: "natur" })).toHaveLength(0);
	});
	it("counts a comment that repeats a rule in force", () => {
		const a = essay("A");
		const b = essay("B");
		const c = say(a.id, "en sträng gräns", "fel");
		const { proposed } = fileProposals(db, a, proposal({ caseIds: [c.id] }));
		decideRule(db, proposed[0] ?? 0, { scope: "always" });
		const again = say(b.id, "stränga gränser", "igen");
		say(b.id, "en annan sak", "ny");
		fileProposals(db, b, proposal({ caseIds: [again.id], mergesInto: proposed[0] ?? null }));
		expect(repeatRate(db)[0]).toMatchObject({ essayId: b.id, comments: 2, repeats: 1 });
	});
	it("ignores a rule no comment stands behind", () => {
		expect(fileProposals(db, essay("A"), proposal({ caseIds: [999] })).proposed).toEqual([]);
	});
	it("finds the sentence, and leaves quotations and notes alone", () => {
		const a = essay("A");
		const c = say(a.id, "en sträng gräns", "fel");
		const { proposed } = fileProposals(db, a, proposal({ caseIds: [c.id] }));
		decideRule(db, proposed[0] ?? 0, { scope: "always" });
		const body = `Han kom sent. Där gick en sträng gräns för handeln. Hon sade "det finns en sträng gräns" och gick.\n\n> En sträng gräns.\n\n[^1]: Om stränga gränser.`;
		expect(codeHits(body, rulesFor(db, a)).map((h) => h.sentence)).toEqual([
			"Där gick en sträng gräns för handeln.",
		]);
	});
	it("gives a stage its rules and the nearest earlier cases", () => {
		const a = essay("A");
		const b = essay("B");
		const near = say(a.id, "formeln höll", "en formel håller inte");
		const far = say(a.id, "havet var blått", "platt");
		db.$client
			.prepare("update cases set embedding = ? where id = ?")
			.run(toBlob(new Float32Array([1, 0])), near.id);
		db.$client
			.prepare("update cases set embedding = ? where id = ?")
			.run(toBlob(new Float32Array([0, 1])), far.id);
		const { language } = lessonBlocks(db, b, [new Float32Array([0.95, 0.1])]);
		expect(language).toContain("formeln höll");
		expect(language).not.toContain("havet var blått");
	});
});

describe("the queue", () => {
	it("runs what the owner waits for first, holds a parked job, and resumes after a restart", () => {
		const a = essay("A");
		const ahead = enqueue(db, "ideas", { priority: 9 });
		const waited = enqueue(db, "write", { essayId: a.id, priority: 1 });
		expect(enqueue(db, "write", { essayId: a.id }).id).toBe(waited.id);
		expect(claim(db)?.id).toBe(waited.id);
		park(db, waited.id, Date.now() + 60_000, "limit");
		expect(claim(db)?.id).toBe(ahead.id);
		expect(claim(db)).toBeUndefined();
		expect(claim(db, Date.now() + 120_000)?.id).toBe(waited.id);
		expect(recover(db)).toBe(2);
		expect(claim(db)?.id).toBe(waited.id);
	});
});
