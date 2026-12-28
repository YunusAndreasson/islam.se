/**
 * What the owner can do, as functions over the database. The server functions check the
 * input and call these; the tests call them directly.
 */
import { createHash } from "node:crypto";
import { applyTextPatches } from "@islam-se/orchestrator/dist/text-patches.js";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
	angles,
	cases,
	choices,
	covers,
	essays,
	ideas,
	jobs,
	messages,
	patches,
	readings,
	versions,
} from "../db/schema.ts";
import { type Anchor, enclosingBlocks, locate } from "./anchor.ts";
import type { CommentKind, EssayType } from "./contracts.ts";
import { splitOpening, withOpening } from "./opening.ts";
import { editBrief } from "./picture.ts";
import { enqueue, PRIORITY, stamp } from "./queue.ts";
import { tidy } from "./tidy.ts";

export type Essay = typeof essays.$inferSelect;
export type Version = typeof versions.$inferSelect;

/** A request the page should show as a sentence, not as a crash. */
export class Refused extends Error {}

export function essayById(db: Db, id: number): Essay {
	const row = db.select().from(essays).where(eq(essays.id, id)).get();
	if (!row) throw new Refused("That essay is not here.");
	return row;
}

export const latest = (db: Db, essayId: number): Version | undefined =>
	db
		.select()
		.from(versions)
		.where(eq(versions.essayId, essayId))
		.orderBy(desc(versions.n))
		.limit(1)
		.get();

const update = (db: Db, id: number, values: Partial<typeof essays.$inferInsert>) =>
	db
		.update(essays)
		.set({ ...values, updatedAt: stamp() })
		.where(eq(essays.id, id))
		.run();

/** What a version says, as one mark. The page sends back the mark of the text it showed. */
export const digest = (v: Pick<Version, "title" | "description" | "body">) =>
	createHash("sha256")
		.update(JSON.stringify([v.title, v.description, v.body]))
		.digest("hex");

// ─── Ideas ───────────────────────────────────────────────────────────────────

export function answerIdea(
	db: Db,
	id: number,
	answer: "take" | "maybe" | "no",
	reason: string,
): { essayId: number | null } {
	const idea = ideaById(db, id);
	if (idea.status === "taken") throw new Refused("You have already taken that idea.");
	return db.transaction(() => {
		const status = answer === "take" ? "taken" : answer;
		db.update(ideas)
			.set({ status, ownerNote: reason, decidedAt: stamp() })
			.where(eq(ideas.id, id))
			.run();
		if (answer !== "maybe")
			db.insert(choices)
				.values({
					kind: "idea",
					option: optionOf(idea),
					taken: answer === "take",
					reason,
				})
				.run();
		const prepared = db
			.select()
			.from(essays)
			.where(and(eq(essays.ideaId, id), eq(essays.state, "prepared")))
			.get();
		if (answer === "no" && prepared) {
			update(db, prepared.id, { state: "dropped" });
			callOff(db, prepared.id);
		}
		if (answer !== "take") return { essayId: null };
		return { essayId: beginEssay(db, idea, reason, prepared) };
	});
}

function ideaById(db: Db, id: number): typeof ideas.$inferSelect {
	const idea = db.select().from(ideas).where(eq(ideas.id, id)).get();
	if (!idea) throw new Refused("That idea is not here.");
	return idea;
}

const optionOf = (idea: typeof ideas.$inferSelect) => `${idea.title}: ${idea.claim}`;

/** Nothing more is started for an essay. What runs already is left to finish. */
const callOff = (db: Db, essayId: number) =>
	db
		.update(jobs)
		.set({ status: "cancelled", finishedAt: stamp() })
		.where(and(eq(jobs.essayId, essayId), inArray(jobs.status, ["queued", "waiting", "failed"])))
		.run();

/** Forget the latest choice of a kind that `option` belongs to. */
function forgetChoice(db: Db, kind: "idea" | "angle", option: string, essayId?: number): void {
	const said = db
		.select({ id: choices.id })
		.from(choices)
		.where(
			and(
				eq(choices.kind, kind),
				eq(choices.option, option),
				essayId === undefined ? undefined : eq(choices.essayId, essayId),
			),
		)
		.orderBy(desc(choices.id))
		.get();
	if (said) db.delete(choices).where(eq(choices.id, said.id)).run();
}

/**
 * An answer was a slip of the hand. The idea goes back to the list it came from, and the
 * desk learns nothing from the slip. What the owner wrote stays with the idea.
 */
export function takeBackAnswer(db: Db, id: number, to: "board" | "maybe" | "reserve"): void {
	const idea = ideaById(db, id);
	if (idea.status === to) return;
	db.transaction(() => {
		const begun = db
			.select()
			.from(essays)
			.where(eq(essays.ideaId, id))
			.orderBy(desc(essays.id))
			.get();
		if (idea.status === "taken") {
			if (begun?.state !== "angles" || begun.angleId !== null)
				throw new Refused("The desk has gone on with that essay. Drop it on its own page instead.");
			callOff(db, begun.id);
			db.delete(messages).where(eq(messages.essayId, begun.id)).run();
		}
		if (idea.status !== "maybe") forgetChoice(db, "idea", optionOf(idea));
		// Angles that are ready, or still being made, wait with the idea.
		if (begun && ["angles", "dropped"].includes(begun.state))
			update(db, begun.id, { state: "prepared" });
		db.update(ideas).set({ status: to, decidedAt: null }).where(eq(ideas.id, id)).run();
	});
}

function beginEssay(
	db: Db,
	idea: typeof ideas.$inferSelect,
	reason: string,
	prepared?: Essay,
): number {
	const essay =
		prepared ??
		db
			.insert(essays)
			.values({ ideaId: idea.id, workingTitle: idea.title, type: idea.type })
			.returning()
			.get();
	update(db, essay.id, { state: "angles" });
	const round = db.select().from(angles).where(eq(angles.essayId, essay.id)).all().length ? 1 : 0;
	if (reason)
		db.insert(messages).values({ essayId: essay.id, round, author: "owner", text: reason }).run();
	// Angles made ahead are ready to read. If the owner had something to say, they are redone.
	if (round === 0 || reason)
		enqueue(db, "angles", { essayId: essay.id, priority: PRIORITY.waited });
	return essay.id;
}

/** The owner's own idea skips the ranking and goes straight to angles. */
export function ownIdea(
	db: Db,
	input: { title: string; text: string; type: EssayType; follows?: string },
): { essayId: number } {
	return db.transaction(() => {
		const idea = db
			.insert(ideas)
			.values({
				batch: stamp().slice(0, 16),
				direction: "owner",
				title: input.title,
				claim: input.text,
				seedKind: "news",
				seedText: input.text,
				seedWhere: "The owner",
				whyNew: "",
				whoObjects: "",
				challenges: "",
				standing: "",
				type: input.type,
				touches: input.follows
					? [{ slug: input.follows, how: "The essay this one follows up" }]
					: [],
				slot: "owner",
				status: "taken",
				decidedAt: stamp(),
			})
			.returning()
			.get();
		db.insert(choices)
			.values({
				kind: "idea",
				option: `${input.title}: ${input.text}`,
				taken: true,
				reason: "The owner's own idea",
			})
			.run();
		return { essayId: beginEssay(db, idea, "") };
	});
}

// ─── The approach ────────────────────────────────────────────────────────────

const roundOf = (db: Db, essayId: number) =>
	db
		.select()
		.from(angles)
		.where(eq(angles.essayId, essayId))
		.orderBy(desc(angles.round))
		.limit(1)
		.get()?.round ?? 0;

export function commentOnAngles(db: Db, essayId: number, text: string): void {
	const essay = essayById(db, essayId);
	if (essay.state !== "angles") throw new Refused("The approach is already settled.");
	db.transaction(() => {
		db.insert(messages)
			.values({ essayId, round: roundOf(db, essayId), author: "owner", text })
			.run();
		enqueue(db, "angles", { essayId, priority: PRIORITY.waited });
	});
}

export function chooseAngle(
	db: Db,
	essayId: number,
	angleId: number,
	note: string,
	hasInterview: boolean,
): void {
	const essay = essayById(db, essayId);
	if (essay.state !== "angles") throw new Refused("The approach is already settled.");
	const all = db.select().from(angles).where(eq(angles.essayId, essayId)).all();
	const angle = all.find((a) => a.id === angleId);
	if (!angle) throw new Refused("That angle is not here.");
	if (angle.type === "portratt" && !hasInterview)
		throw new Refused("A portrait needs a conversation. Add your interview below first.");
	db.transaction(() => {
		if (note)
			db.insert(messages)
				.values({ essayId, round: angle.round, author: "owner", text: note })
				.run();
		for (const a of all.filter((x) => x.round === angle.round))
			db.insert(choices)
				.values({
					kind: "angle",
					essayId,
					option: `${a.name}: ${a.claim}`,
					taken: a.id === angleId,
					reason: a.id === angleId ? note : "",
				})
				.run();
		// Angles that were being redone are not needed any more.
		db.update(jobs)
			.set({ status: "cancelled", finishedAt: stamp() })
			.where(
				and(
					eq(jobs.essayId, essayId),
					eq(jobs.kind, "angles"),
					inArray(jobs.status, ["queued", "waiting"]),
				),
			)
			.run();
		update(db, essayId, {
			angleId,
			type: angle.type,
			state: "evidence",
			assignment: null,
			evidence: null,
		});
		enqueue(db, "evidence", { essayId, priority: PRIORITY.waited });
	});
}

export function answerEvidence(
	db: Db,
	essayId: number,
	answer: "go" | "go-changed" | "change" | "drop",
	note: string,
): void {
	const essay = essayById(db, essayId);
	if (essay.state !== "evidence-ready")
		throw new Refused("There is no evidence page waiting for an answer.");
	if (answer === "drop") {
		dropEssay(db, essayId, note);
		return;
	}
	db.transaction(() => {
		// The brief is rewritten from this before the author starts, so the answer itself is
		// said in words and not only the note.
		const said = {
			go: "Write it, with the claim as it stands.",
			"go-changed": "Write it, with the change the evidence check proposed.",
			change: "",
		}[answer];
		const text = [said, note.trim()].filter(Boolean).join(" ");
		if (text)
			db.insert(messages)
				.values({ essayId, round: roundOf(db, essayId), author: "owner", text })
				.run();
		if (answer !== "change") {
			update(db, essayId, { state: "writing" });
			enqueue(db, "write", { essayId, priority: PRIORITY.waited });
			return;
		}
		// The evidence says the approach should change, so the talk about angles opens again.
		const page = essay.evidence;
		if (page)
			db.insert(messages)
				.values({
					essayId,
					round: roundOf(db, essayId),
					author: "desk",
					text: `The evidence check found: ${page.summary}${page.proposedChange ? ` Proposed change: ${page.proposedChange}` : ""}`,
				})
				.run();
		update(db, essayId, { state: "angles", angleId: null });
		enqueue(db, "angles", { essayId, priority: PRIORITY.waited });
	});
}

const droppedAs = (essay: Essay) => `Dropped: ${essay.assignment?.thesis ?? essay.workingTitle}`;

export function dropEssay(db: Db, essayId: number, reason: string): void {
	const essay = essayById(db, essayId);
	if (["published", "publishing"].includes(essay.state))
		throw new Refused("A published essay is not dropped here.");
	db.transaction(() => {
		update(db, essayId, { state: "dropped" });
		if (reason)
			db.insert(choices)
				.values({ kind: "angle", essayId, option: droppedAs(essay), taken: false, reason })
				.run();
		callOff(db, essayId);
	});
}

/** A dropped essay comes back to the last page where the owner had something to decide. */
export function takeUp(db: Db, essayId: number): void {
	const essay = essayById(db, essayId);
	if (essay.state !== "dropped") throw new Refused("That essay is on the desk already.");
	db.transaction(() => {
		forgetChoice(db, "angle", droppedAs(essay), essayId);
		if (latest(db, essayId)) {
			update(db, essayId, { state: "reading" });
			return;
		}
		if (essay.evidence) {
			update(db, essayId, { state: "evidence-ready" });
			return;
		}
		update(db, essayId, { state: "angles", angleId: null });
		if (roundOf(db, essayId) === 0) enqueue(db, "angles", { essayId, priority: PRIORITY.waited });
	});
}

// ─── Reading ─────────────────────────────────────────────────────────────────

export function addComment(
	db: Db,
	essayId: number,
	input: Anchor & { versionId: number; kind: CommentKind; comment: string },
): number {
	const essay = essayById(db, essayId);
	const version = latest(db, essayId);
	if (!version || version.id !== input.versionId)
		throw new Refused("The text has changed since you opened it. Reload the page, then comment.");
	const spot = input.quote ? locate(version.body, input) : null;
	if (input.quote && !spot)
		throw new Refused("That passage could not be found in the text. Select a little less.");
	if (!(input.comment || input.kind === "good")) throw new Refused("Write what is wrong with it.");
	return db
		.insert(cases)
		.values({
			source: "comment",
			essayId,
			versionId: version.id,
			essayType: essay.type,
			kind: input.kind,
			quote: input.quote,
			prefix: input.prefix,
			suffix: input.suffix,
			comment: input.comment,
			before: spot ? version.body.slice(spot.start, spot.end) : "",
			status: input.kind === "good" ? "accepted" : "open",
		})
		.returning()
		.get().id;
}

/**
 * The desk asked and the owner answered. The answer becomes a comment on the passage, so it
 * is carried out and remembered like any other. An empty answer leaves the text as it is.
 */
export function answerQuestion(
	db: Db,
	essayId: number,
	input: { versionId: number; questionId: number; answer: string },
): void {
	const essay = essayById(db, essayId);
	const asked = essay.questions?.find((q) => q.id === input.questionId);
	if (!asked || asked.answer !== null) throw new Refused("That question has been answered.");
	db.transaction(() => {
		if (input.answer) {
			const version = latest(db, essayId);
			const anchor = { quote: asked.quote, prefix: "", suffix: "" };
			const there = version && asked.quote && locate(version.body, anchor);
			addComment(db, essayId, {
				...anchor,
				quote: there ? asked.quote : "",
				versionId: input.versionId,
				kind: asked.kind,
				comment: `The desk asked: ${asked.question}\nIt suggested: ${asked.suggestion}\nAnswer: ${input.answer}`,
			});
		}
		update(db, essayId, {
			questions: essay.questions?.map((q) => (q === asked ? { ...q, answer: input.answer } : q)),
		});
	});
}

/** Choose between two openings, or say that it makes no difference. */
export function pickOpening(
	db: Db,
	essayId: number,
	input: { versionId: number; pick: "first" | "second" | "neither"; reason: string },
): void {
	const essay = essayById(db, essayId);
	const version = latest(db, essayId);
	const two = essay.openings;
	if (!two || two.picked !== null) throw new Refused("There is no opening to choose here.");
	if (essay.state !== "reading" || version?.id !== input.versionId || two.versionId !== version.id)
		throw new Refused("The text has changed since. Reload the page.");
	const second = two.first === "desk" ? "other" : "desk";
	const picked =
		input.pick === "neither" ? input.pick : input.pick === "first" ? two.first : second;
	db.transaction(() => {
		if (picked !== "neither")
			for (const by of ["desk", "other"] as const)
				db.insert(choices)
					.values({
						kind: "opening",
						essayId,
						option: two[by],
						taken: by === picked,
						reason: input.reason,
						madeBy: by === "desk" ? "claude" : "astra",
					})
					.run();
		if (picked === "other") {
			const rest = splitOpening(version.body)?.rest;
			if (rest === undefined) throw new Refused("The text has changed since. Reload the page.");
			db.insert(versions)
				.values({
					essayId,
					n: version.n + 1,
					title: version.title,
					description: version.description,
					body: tidy(withOpening(two.other, rest, two.notes)),
					origin: "opening",
				})
				.run();
			enqueue(db, "checks", { essayId, priority: PRIORITY.waited });
		}
		update(db, essayId, { openings: { ...two, picked } });
	});
}

/**
 * A month after publishing the owner looks at the essay once more. What is worth going on
 * with becomes a new essay; an empty text says that there is nothing to add.
 */
export function lookBack(db: Db, essayId: number, text: string): { next: number | null } {
	const essay = essayById(db, essayId);
	if (!essay.lookBackAt || essay.state !== "published")
		throw new Refused("There is nothing to look back on yet.");
	return db.transaction(() => {
		update(db, essayId, { lookBackAt: null });
		if (!text) return { next: null };
		const title = `Follow-up to ${essay.workingTitle}`;
		const follows = essay.slug ?? undefined;
		return { next: ownIdea(db, { title, text, type: essay.type, follows }).essayId };
	});
}

export function withdrawComment(db: Db, caseId: number): void {
	const row = db.select().from(cases).where(eq(cases.id, caseId)).get();
	if (row?.source !== "comment") throw new Refused("That comment is not here.");
	if (row.status === "answered")
		throw new Refused("That comment has been answered. Refuse the change instead.");
	db.update(cases).set({ status: "withdrawn" }).where(eq(cases.id, caseId)).run();
}

export function sendComments(db: Db, essayId: number): void {
	const essay = essayById(db, essayId);
	if (!["reading", "cover", "ready", "published"].includes(essay.state))
		throw new Refused("The text is being worked on already.");
	const open = db
		.select()
		.from(cases)
		.where(and(eq(cases.essayId, essayId), eq(cases.status, "open")))
		.all();
	if (open.length === 0) throw new Refused("There is nothing to send yet.");
	db.transaction(() => {
		update(db, essayId, { state: "revising" });
		enqueue(db, "revise", { essayId, priority: PRIORITY.waited });
	});
}

/**
 * When the whole is wrong, changing passages does not help. The essay is written again from
 * the comments, with the sources it already has, and goes through every check once more.
 */
export function writeAgain(db: Db, essayId: number): void {
	const essay = essayById(db, essayId);
	const version = latest(db, essayId);
	if (!(version && ["reading", "cover", "ready"].includes(essay.state)))
		throw new Refused("The text is being worked on already.");
	const said = db
		.select()
		.from(cases)
		.where(and(eq(cases.essayId, essayId), eq(cases.status, "open")))
		.all();
	if (said.length === 0)
		throw new Refused("Say first what is wrong, about a passage or about the whole text.");
	db.transaction(() => {
		update(db, essayId, { state: "writing", questions: null, openings: null });
		enqueue(db, "write", { essayId, payload: { again: version.id }, priority: PRIORITY.waited });
	});
}

/** The owner rewrites a paragraph by hand. The pair is the best kind of lesson there is. */
export function rewrite(
	db: Db,
	essayId: number,
	input: Anchor & { versionId: number; replacement: string; comment: string },
): void {
	const essay = essayById(db, essayId);
	const version = latest(db, essayId);
	if (!version || version.id !== input.versionId)
		throw new Refused("The text has changed since you opened it. Reload the page, then edit.");
	const spot = locate(version.body, input);
	if (!spot) throw new Refused("That passage could not be found in the text.");
	const block = enclosingBlocks(version.body, spot);
	const before = version.body.slice(block.start, block.end);
	const after = input.replacement.trim();
	if (before === after) return;
	db.transaction(() => {
		db.insert(versions)
			.values({
				essayId,
				n: version.n + 1,
				title: version.title,
				description: version.description,
				body: version.body.slice(0, block.start) + after + version.body.slice(block.end),
				origin: "hand",
			})
			.run();
		db.insert(cases)
			.values({
				source: "comment",
				essayId,
				versionId: version.id,
				essayType: essay.type,
				kind: "swedish",
				quote: input.quote,
				prefix: input.prefix,
				suffix: input.suffix,
				comment: input.comment,
				before,
				after,
				status: "accepted",
			})
			.run();
		enqueue(db, "checks", { essayId, priority: PRIORITY.waited });
	});
}

/** The Markdown of the paragraph a passage stands in, for the hand edit. */
export function sourceOf(db: Db, essayId: number, anchor: Anchor): string {
	const version = latest(db, essayId);
	const spot = version && locate(version.body, anchor);
	if (!spot) throw new Refused("That passage could not be found in the text.");
	const block = enclosingBlocks(version.body, spot);
	return version.body.slice(block.start, block.end);
}

export function saveDetails(
	db: Db,
	essayId: number,
	input: { title: string; description: string; category: string },
): void {
	const version = latest(db, essayId);
	if (!version) throw new Refused("There is no text yet.");
	db.transaction(() => {
		if (version.title !== input.title || version.description !== input.description) {
			db.insert(versions)
				.values({
					essayId,
					n: version.n + 1,
					title: input.title,
					description: input.description,
					body: version.body,
					origin: "hand",
				})
				.run();
			enqueue(db, "checks", { essayId, priority: PRIORITY.waited });
		}
		update(db, essayId, { category: input.category || null, workingTitle: input.title });
	});
}

export interface PatchAnswer {
	id: number;
	take: boolean;
	/** What is wrong with a refused change. It opens a new comment on the same passage. */
	comment: string;
}

/** Settle a round of proposed changes. The taken ones make one new version. */
export function answerPatches(
	db: Db,
	essayId: number,
	answers: PatchAnswer[],
): { refused: string[] } {
	const essay = essayById(db, essayId);
	const version = latest(db, essayId);
	if (essay.state !== "revising" || !version)
		throw new Refused("There are no changes waiting for you.");
	const proposed = db
		.select()
		.from(patches)
		.where(and(eq(patches.essayId, essayId), eq(patches.status, "proposed")))
		.orderBy(patches.id)
		.all();
	const byId = new Map(answers.map((a) => [a.id, a]));
	const unanswered = proposed.filter((p) => !byId.has(p.id));
	if (unanswered.length)
		throw new Refused(`${unanswered.length} changes are still without an answer.`);
	const taken = proposed.filter((p) => byId.get(p.id)?.take);
	return db.transaction(() => {
		let body = version.body;
		const refused: string[] = [];
		const reopened = new Set<number>();
		for (const p of taken) {
			// The guards ran when the change was proposed, and the owner has seen it since.
			const done = applyTextPatches(body, [p], { protectHeadings: false, sourceEdits: true });
			body = done.body;
			const reason = done.rejected[0]?.reason;
			if (reason) {
				refused.push(reason);
				// Taken but not made: the comment stands open again instead of passing for solved.
				if (p.caseId !== null) reopened.add(p.caseId);
			}
			db.update(patches)
				.set({ status: reason ? "blocked" : "accepted", blockedFor: reason ?? "" })
				.where(eq(patches.id, p.id))
				.run();
			if (!reason && p.caseId !== null)
				db.update(cases)
					.set({ before: p.original, after: p.replacement, meaningChanged: p.meaningChanged })
					.where(eq(cases.id, p.caseId))
					.run();
		}
		for (const p of proposed.filter((x) => !byId.get(x.id)?.take)) {
			db.update(patches).set({ status: "refused" }).where(eq(patches.id, p.id)).run();
			const comment = byId.get(p.id)?.comment.trim();
			const from =
				p.caseId === null ? undefined : db.select().from(cases).where(eq(cases.id, p.caseId)).get();
			if (!comment) continue;
			db.insert(cases)
				.values({
					source: "comment",
					essayId,
					versionId: version.id,
					essayType: essay.type,
					kind: from?.kind ?? "swedish",
					quote: from?.quote ?? p.original,
					prefix: from?.prefix ?? "",
					suffix: from?.suffix ?? "",
					comment: `${from ? `${from.comment}\n` : ""}Your change was »${p.replacement}«. ${comment}`,
					before: from?.before ?? p.original,
				})
				.run();
		}
		db.update(cases)
			.set({ status: "accepted" })
			.where(and(eq(cases.essayId, essayId), eq(cases.status, "answered")))
			.run();
		if (reopened.size)
			db.update(cases)
				.set({ status: "open" })
				.where(inArray(cases.id, [...reopened]))
				.run();
		if (body !== version.body) {
			db.insert(versions)
				.values({
					essayId,
					n: version.n + 1,
					title: version.title,
					description: version.description,
					body: tidy(body),
					origin: "revision",
				})
				.run();
			enqueue(db, "checks", { essayId, priority: PRIORITY.waited });
		}
		update(db, essayId, { state: "reading" });
		return { refused };
	});
}

/** The owner has read to the end and is content. Cover and lessons can start. */
export function finishReading(db: Db, essayId: number, versionId: number, seconds: number): void {
	const essay = essayById(db, essayId);
	const version = latest(db, essayId);
	if (essay.state !== "reading") throw new Refused("There is no text waiting to be read.");
	if (version?.id !== versionId)
		throw new Refused("The text has changed since you opened it. Reload the page.");
	const open = db
		.select()
		.from(cases)
		.where(and(eq(cases.essayId, essayId), eq(cases.status, "open")))
		.all();
	if (open.length)
		throw new Refused("You have comments that are not sent. Send them or take them back first.");
	db.transaction(() => {
		db.insert(readings).values({ essayId, versionId, seconds }).run();
		// A corrected essay keeps its picture.
		update(db, essayId, { state: essay.coverId ? "ready" : "cover" });
		if (
			!(
				essay.coverId ||
				db
					.select()
					.from(covers)
					.where(and(eq(covers.essayId, essayId), ne(covers.status, "failed")))
					.get()
			)
		)
			enqueue(db, "cover", { essayId, priority: PRIORITY.waited });
		enqueue(db, "lessons", { essayId });
	});
}

// ─── Covers ──────────────────────────────────────────────────────────────────

export function changeCover(db: Db, coverId: number, change: string): void {
	const cover = db.select().from(covers).where(eq(covers.id, coverId)).get();
	if (!cover?.file) throw new Refused("That picture is not here.");
	db.transaction(() => {
		const { essayId, idea, alt, caption } = cover;
		db.insert(covers)
			.values({
				essayId,
				parentId: cover.id,
				idea: `${idea} Changed: ${change}`,
				brief: editBrief(change),
				alt,
				caption,
			})
			.run();
		db.insert(choices)
			.values({ kind: "cover", essayId, option: idea, taken: false, reason: change })
			.run();
		enqueue(db, "cover-edit", {
			essayId,
			priority: PRIORITY.waited,
			payload: { from: coverId, change },
		});
	});
}

/** Neither picture will do. The reasons go to the next plan. */
export function newCovers(db: Db, essayId: number, reason: string): void {
	db.transaction(() => {
		const shown = db
			.select()
			.from(covers)
			.where(and(eq(covers.essayId, essayId), inArray(covers.status, ["ready", "failed"])))
			.all();
		for (const c of shown) {
			if (c.status === "ready")
				db.insert(choices)
					.values({ kind: "cover", essayId, option: c.idea, taken: false, reason })
					.run();
			db.update(covers).set({ status: "refused" }).where(eq(covers.id, c.id)).run();
		}
		enqueue(db, "cover", { essayId, priority: PRIORITY.waited });
	});
}

export function pickCover(db: Db, coverId: number, words: { alt: string; caption: string }): void {
	const cover = db.select().from(covers).where(eq(covers.id, coverId)).get();
	if (!cover?.file) throw new Refused("That picture is not here.");
	const essay = essayById(db, cover.essayId);
	db.transaction(() => {
		db.update(covers)
			.set({ status: "ready" })
			.where(and(eq(covers.essayId, essay.id), eq(covers.status, "picked")))
			.run();
		db.update(covers)
			.set({ status: "picked", ...words })
			.where(eq(covers.id, coverId))
			.run();
		if (essay.coverId !== coverId)
			db.insert(choices)
				.values({ kind: "cover", essayId: essay.id, option: cover.idea, taken: true })
				.run();
		update(db, essay.id, { coverId, state: essay.state === "cover" ? "ready" : essay.state });
	});
}
