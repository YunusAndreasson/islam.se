import { desc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, migrateDb, openDb } from "../db/client.ts";
import {
	angles,
	cases,
	choices,
	essays,
	ideas,
	jobs,
	messages,
	patches,
	versions,
} from "../db/schema.ts";
import {
	addComment,
	answerEvidence,
	answerIdea,
	answerPatches,
	answerQuestion,
	chooseAngle,
	digest,
	dropEssay,
	finishReading,
	latest,
	lookBack,
	pickOpening,
	Refused,
	rewrite,
	sendComments,
	takeBackAnswer,
	takeUp,
	withdrawComment,
	writeAgain,
} from "./actions.ts";
import { todayView } from "./view.ts";

let db: Db;
const queued = () =>
	db
		.select()
		.from(jobs)
		.all()
		.filter((j) => j.status === "queued")
		.map((j) => j.kind);
const state = (id: number) => db.select().from(essays).where(eq(essays.id, id)).get()?.state;

const idea = () =>
	db
		.insert(ideas)
		.values({
			batch: "b",
			direction: "sources",
			title: "En lånad gryta",
			claim: "Lån är en plikt.",
			seedKind: "passage",
			seedText: "s",
			seedWhere: "w",
			whyNew: "n",
			whoObjects: "o",
			challenges: "c",
			standing: "agreed",
			type: "arkivfynd",
			touches: [],
			status: "board",
		})
		.returning()
		.get();
const angle = (essayId: number, type: "arkivfynd" | "portratt" = "arkivfynd") =>
	db
		.insert(angles)
		.values({
			essayId,
			round: 1,
			name: "Grytan",
			claim: "c",
			objection: "o",
			opening: "o",
			type,
			buildsOn: [],
			sources: ["s"],
			leavesOut: "l",
		})
		.returning()
		.get();

const BODY =
	"Första stycket säger en sak.\n\nAndra stycket är *lite* för långt och trögt.\n\nTredje stycket slutar här.";
function reading(): { essayId: number; versionId: number } {
	const e = db
		.insert(essays)
		.values({ workingTitle: "t", type: "arkivfynd", state: "reading" })
		.returning()
		.get();
	const v = db
		.insert(versions)
		.values({ essayId: e.id, n: 1, title: "t", description: "d", body: BODY, origin: "pipeline" })
		.returning()
		.get();
	return { essayId: e.id, versionId: v.id };
}
const passage = { quote: "är lite för långt", prefix: "Andra stycket ", suffix: " och trögt." };

beforeEach(() => {
	db = openDb(":memory:");
	migrateDb(db);
});

describe("from idea to go-ahead", () => {
	it("never queues writing before the owner has said go to the evidence", () => {
		const { essayId } = answerIdea(db, idea().id, "take", "Ta den.");
		if (essayId === null) throw new Error("no essay");
		expect(queued()).toEqual(["angles"]);
		chooseAngle(db, essayId, angle(essayId).id, "Börja i köket.", false);
		expect(state(essayId)).toBe("evidence");
		expect(queued()).toEqual(["evidence"]);
		expect(() => answerEvidence(db, essayId, "go", "")).toThrow(Refused);
		db.update(essays).set({ state: "evidence-ready" }).where(eq(essays.id, essayId)).run();
		answerEvidence(db, essayId, "go-changed", "Name nobody.");
		expect(queued()).toContain("write");
		const last = db.select().from(messages).orderBy(desc(messages.id)).get();
		expect(last?.text, "the author's brief is rewritten from the owner's answer").toBe(
			"Write it, with the change the evidence check proposed. Name nobody.",
		);
	});
	it("shows angles made ahead without running them again, and drops them with the idea", () => {
		const one = idea();
		const e = db
			.insert(essays)
			.values({ ideaId: one.id, workingTitle: "t", type: "natur", state: "prepared" })
			.returning()
			.get();
		angle(e.id);
		expect(answerIdea(db, one.id, "take", "").essayId).toBe(e.id);
		expect(queued()).toEqual([]);
		const two = idea();
		const f = db
			.insert(essays)
			.values({ ideaId: two.id, workingTitle: "t", type: "natur", state: "prepared" })
			.returning()
			.get();
		answerIdea(db, two.id, "no", "Tråkig.");
		expect(state(f.id)).toBe("dropped");
		expect(
			db
				.select()
				.from(choices)
				.all()
				.map((c) => c.taken),
		).toEqual([true, false]);
		takeBackAnswer(db, two.id, "board");
		expect(state(f.id), "a no taken back leaves no trace").toBe("prepared");
		expect(db.select().from(choices).all()).toHaveLength(1);
	});
	it("takes back a yes as long as the desk has not gone on with it", () => {
		const one = idea();
		const { essayId } = answerIdea(db, one.id, "take", "Vänd på det.");
		if (essayId === null) throw new Error("no essay");
		takeBackAnswer(db, one.id, "reserve");
		expect(db.select().from(ideas).get()).toMatchObject({
			status: "reserve",
			ownerNote: "Vänd på det.",
		});
		expect(queued()).toEqual([]);
		expect(db.select().from(choices).all()).toEqual([]);
		expect(db.select().from(messages).all()).toEqual([]);
		expect(todayView(db)).toMatchObject({ waiting: [], working: [], dropped: [] });
		expect(answerIdea(db, one.id, "take", "").essayId, "the same essay goes on").toBe(essayId);
		chooseAngle(db, essayId, angle(essayId).id, "", false);
		expect(() => takeBackAnswer(db, one.id, "board")).toThrow(Refused);
	});
	it("finds a dropped essay again where it was left", () => {
		const { essayId } = answerIdea(db, idea().id, "take", "");
		if (essayId === null) throw new Error("no essay");
		dropEssay(db, essayId, "Inte nu.");
		expect(queued()).toEqual([]);
		expect(todayView(db).dropped.map((e) => e.id)).toEqual([essayId]);
		takeUp(db, essayId);
		expect(state(essayId)).toBe("angles");
		expect(queued(), "it has no angles yet").toEqual(["angles"]);
		expect(
			db
				.select()
				.from(choices)
				.all()
				.map((c) => c.taken),
			"the reason for dropping it counts no longer",
		).toEqual([true]);
		expect(() => takeUp(db, essayId)).toThrow(Refused);
		const read = reading();
		dropEssay(db, read.essayId, "");
		takeUp(db, read.essayId);
		expect(state(read.essayId)).toBe("reading");
	});
	it("refuses a portrait without a conversation", () => {
		const { essayId } = answerIdea(db, idea().id, "take", "");
		if (essayId === null) throw new Error("no essay");
		const a = angle(essayId, "portratt");
		expect(() => chooseAngle(db, essayId, a.id, "", false)).toThrow(/conversation/);
		chooseAngle(db, essayId, a.id, "", true);
		expect(state(essayId)).toBe("evidence");
	});
});

describe("reading and revising", () => {
	const ask = (essayId: number, quote: string) =>
		db
			.update(essays)
			.set({
				questions: [
					{
						id: 1,
						question: "Ta bort?",
						suggestion: "Ja.",
						kind: "structure",
						quote,
						answer: null,
					},
				],
			})
			.where(eq(essays.id, essayId))
			.run();
	const asked = (essayId: number) =>
		db.select().from(essays).where(eq(essays.id, essayId)).get()?.questions?.[0]?.answer;

	it("turns an answered question into a comment on its passage, once", () => {
		const { essayId, versionId } = reading();
		ask(essayId, "är lite för långt");
		answerQuestion(db, essayId, { versionId, questionId: 1, answer: "Ja, stryk." });
		const row = db.select().from(cases).get();
		expect(row).toMatchObject({
			kind: "structure",
			quote: "är lite för långt",
			before: "är *lite* för långt",
			status: "open",
		});
		expect(row?.comment).toContain("Answer: Ja, stryk.");
		expect(asked(essayId)).toBe("Ja, stryk.");
		expect(() => answerQuestion(db, essayId, { versionId, questionId: 1, answer: "x" })).toThrow(
			Refused,
		);
	});

	it("puts the picked opening in place, and remembers both without saying whose was whose", () => {
		const { essayId } = reading();
		const body = `Gammal ${"ord ".repeat(60)}[^1]\n\n## Rubrik\n\nResten.[^2]\n\n[^1]: Ett.\n\n[^2]: Två.`;
		const versionId = db
			.insert(versions)
			.values({ essayId, n: 9, title: "T", description: "D", body, origin: "rules" })
			.returning()
			.get().id;
		const offer = {
			versionId,
			desk: "Gammal",
			other: "Ny öppning.[^ny1]",
			notes: ["[^ny1]: Ny källa."],
			first: "desk" as const,
		};
		db.update(essays)
			.set({ openings: { ...offer, picked: null } })
			.where(eq(essays.id, essayId))
			.run();
		pickOpening(db, essayId, { versionId, pick: "second", reason: "Den vill jag läsa." });
		expect(latest(db, essayId)?.body).toBe(
			"Ny öppning.[^1]\n\n## Rubrik\n\nResten.[^2]\n\n[^1]: Ny källa.\n[^2]: Två.",
		);
		const said = db.select().from(choices).where(eq(choices.kind, "opening")).all();
		expect(said.map((c) => [c.madeBy, c.taken])).toEqual([
			["claude", false],
			["astra", true],
		]);
		expect(queued()).toContain("checks");
		expect(() => pickOpening(db, essayId, { versionId, pick: "first", reason: "" })).toThrow(
			Refused,
		);
	});

	it("looks back once, and turns an answer into a new essay that knows what it follows", () => {
		const { essayId } = reading();
		expect(() => lookBack(db, essayId, "Mer om nyckeln.")).toThrow(Refused);
		db.update(essays)
			.set({ state: "published", slug: "nyckeln", lookBackAt: "2026-01-01T00:00:00.000Z" })
			.where(eq(essays.id, essayId))
			.run();
		expect(todayView(db).waiting.map((e) => e.next)).toContain("Look back");
		const { next } = lookBack(db, essayId, "Mer om nyckeln.");
		const idea = db.select().from(ideas).orderBy(desc(ideas.id)).get();
		expect(idea?.touches[0]?.slug).toBe("nyckeln");
		expect(next).toBeGreaterThan(essayId);
		expect(todayView(db).waiting.map((e) => e.next)).not.toContain("Look back");
		expect(() => lookBack(db, essayId, "")).toThrow(Refused);
	});

	it("leaves no comment when the owner lets the text stand, and survives a lost passage", () => {
		const first = reading();
		ask(first.essayId, "är lite för långt");
		answerQuestion(db, first.essayId, { versionId: first.versionId, questionId: 1, answer: "" });
		expect(db.select().from(cases).all()).toHaveLength(0);
		expect(asked(first.essayId)).toBe("");
		const second = reading();
		ask(second.essayId, "ord som inte finns kvar");
		answerQuestion(db, second.essayId, {
			versionId: second.versionId,
			questionId: 1,
			answer: "Ja.",
		});
		expect(db.select().from(cases).get()?.quote).toBe("");
	});

	it("keeps a comment word for word, and lets it be taken back but not deleted", () => {
		const { essayId, versionId } = reading();
		const id = addComment(db, essayId, {
			...passage,
			versionId,
			kind: "swedish",
			comment: "Tungt.",
		});
		const row = db.select().from(cases).where(eq(cases.id, id)).get();
		expect(row?.before).toBe("är *lite* för långt");
		expect(() =>
			db.update(cases).set({ comment: "Annat" }).where(eq(cases.id, id)).run(),
		).toThrow();
		expect(() => db.delete(cases).where(eq(cases.id, id)).run()).toThrow();
		withdrawComment(db, id);
		expect(() => sendComments(db, essayId)).toThrow(/nothing to send/);
	});
	it("refuses comments on a text that has changed, and on words that are not there", () => {
		const { essayId, versionId } = reading();
		expect(() =>
			addComment(db, essayId, {
				...passage,
				quote: "finns inte",
				versionId,
				kind: "fact",
				comment: "x",
			}),
		).toThrow(Refused);
		rewrite(db, essayId, {
			...passage,
			versionId,
			replacement: "Andra stycket är kortare.",
			comment: "",
		});
		expect(latest(db, essayId)?.body).toBe(
			"Första stycket säger en sak.\n\nAndra stycket är kortare.\n\nTredje stycket slutar här.",
		);
		expect(() =>
			addComment(db, essayId, { ...passage, versionId, kind: "swedish", comment: "x" }),
		).toThrow(/changed/);
		expect(db.select().from(cases).get()?.after).toBe("Andra stycket är kortare.");
	});
	it("puts accepted changes in one new version and turns a refused one into a new comment", () => {
		const { essayId, versionId } = reading();
		const a = addComment(db, essayId, {
			...passage,
			versionId,
			kind: "swedish",
			comment: "Tungt.",
		});
		sendComments(db, essayId);
		const patch = (caseId: number | null, original: string, replacement: string) =>
			db
				.insert(patches)
				.values({ essayId, versionId, caseId, original, replacement, reason: "r" })
				.returning()
				.get().id;
		const p = patch(a, "för långt och trögt", "för långt");
		const q = patch(null, "slutar här", "är slut");
		db.update(cases).set({ status: "answered" }).where(eq(cases.id, a)).run();
		expect(() => answerPatches(db, essayId, [{ id: p, take: true, comment: "" }])).toThrow(
			/without an answer/,
		);
		answerPatches(db, essayId, [
			{ id: p, take: true, comment: "" },
			{ id: q, take: false, comment: "Den var bra som den var." },
		]);
		const v = latest(db, essayId);
		expect([v?.n, v?.origin]).toEqual([2, "revision"]);
		expect(v?.body).toContain("*lite* för långt.\n\nTredje stycket slutar här.");
		const open = db.select().from(cases).where(eq(cases.status, "open")).all();
		expect(open.map((c) => c.quote)).toEqual(["slutar här"]);
		expect(() => finishReading(db, essayId, v?.id ?? 0, 60)).toThrow(/not sent/);
		expect(db.select().from(cases).where(eq(cases.id, a)).get()?.after).toBe("för långt");
	});
	it("writes the whole essay again, but only when something has been said", () => {
		const { essayId, versionId } = reading();
		expect(() => writeAgain(db, essayId)).toThrow(/what is wrong/);
		const whole = { quote: "", prefix: "", suffix: "" };
		addComment(db, essayId, { ...whole, versionId, kind: "structure", comment: "Börja om." });
		db.update(essays).set({ questions: [] }).where(eq(essays.id, essayId)).run();
		writeAgain(db, essayId);
		expect(state(essayId)).toBe("writing");
		const row = db.select().from(essays).where(eq(essays.id, essayId)).get();
		expect(row?.questions).toBeNull();
		const job = db.select().from(jobs).where(eq(jobs.kind, "write")).get();
		expect(job?.payload).toEqual({ again: versionId });
		expect(() => writeAgain(db, essayId)).toThrow(/already/);
	});
	it("opens a comment again when the change that answered it could not be made", () => {
		const { essayId, versionId } = reading();
		const a = addComment(db, essayId, {
			...passage,
			versionId,
			kind: "swedish",
			comment: "Tungt.",
		});
		sendComments(db, essayId);
		db.update(cases).set({ status: "answered" }).where(eq(cases.id, a)).run();
		const patch = (original: string, replacement: string) =>
			db
				.insert(patches)
				.values({ essayId, versionId, caseId: a, original, replacement, reason: "r" })
				.returning()
				.get().id;
		// The first change takes away the words the second one needs.
		const ids = [patch("lite* för långt", "lite* långt"), patch("för långt och trögt", "tungt")];
		const { refused } = answerPatches(
			db,
			essayId,
			ids.map((id) => ({ id, take: true, comment: "" })),
		);
		expect(refused).toHaveLength(1);
		expect(db.select().from(cases).where(eq(cases.id, a)).get()?.status).toBe("open");
	});
	it("takes the note away with the passage it belonged to, and numbers the rest again", () => {
		const { essayId } = reading();
		const body = "Ett.[^1] Två.[^2]\n\nTre.[^3]\n\n[^1]: A.\n[^2]: B.\n[^3]: C.";
		const v = db
			.insert(versions)
			.values({ essayId, n: 2, title: "t", description: "d", body, origin: "hand" })
			.returning()
			.get();
		db.update(essays).set({ state: "revising" }).where(eq(essays.id, essayId)).run();
		const cut = db
			.insert(patches)
			.values({
				essayId,
				versionId: v.id,
				original: " Två.[^2]",
				replacement: "",
				reason: "r",
				meaningChanged: true,
			})
			.returning()
			.get();
		expect(answerPatches(db, essayId, [{ id: cut.id, take: true, comment: "" }]).refused).toEqual(
			[],
		);
		expect(latest(db, essayId)?.body).toBe("Ett.[^1]\n\nTre.[^2]\n\n[^1]: A.\n[^2]: C.");
	});
	it("moves on to cover and lessons only for the text that was read", () => {
		const { essayId, versionId } = reading();
		expect(() => finishReading(db, essayId, versionId + 1, 60)).toThrow(/changed/);
		finishReading(db, essayId, versionId, 60);
		expect(state(essayId)).toBe("cover");
		expect(queued().sort()).toEqual(["cover", "lessons"]);
	});
	it("gives another mark to any other text", () => {
		const v = { title: "a", description: "b", body: "c" };
		expect(digest(v)).not.toBe(digest({ ...v, title: "ab", description: "" }));
		expect(digest(v)).toBe(digest({ ...v }));
	});
});
