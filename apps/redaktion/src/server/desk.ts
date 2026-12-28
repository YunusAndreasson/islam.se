import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { type Db, dataDir, db } from "../db/client.ts";
import { essays, positions, rules } from "../db/schema.ts";
import * as act from "../desk/actions.ts";
import { CATEGORIES } from "../desk/article.ts";
import { CommentKind, EssayType } from "../desk/contracts.ts";
import { compile, decideRule } from "../desk/lessons.ts";
import { cancel, enqueue, PRIORITY, retry, stamp } from "../desk/queue.ts";
import { essayView, ideasView, lessonsView, todayView } from "../desk/view.ts";
import { pendingOnMaster, readAnswers, requestPublish } from "./publish.ts";

/**
 * Everything the pages ask for. Reading goes through GET, every change through POST. A
 * request the desk turns down comes back as a sentence for the page to show.
 */

export type Answer<T = object> = ({ error?: undefined } & T) | { error: string };

function answer<T extends object>(run: (db: Db) => T): Answer<T> {
	try {
		return run(db());
	} catch (error) {
		if (error instanceof act.Refused) return { error: error.message };
		throw error;
	}
}
const done = (run: (db: Db) => void): Answer =>
	answer((d) => {
		run(d);
		return {};
	});

// These sentences are shown to the owner as they stand.
const id = z.number().int().positive();
const text = z.string().trim().max(20_000, "That is longer than 20,000 characters. Shorten it.");
const filled = (missing: string) => text.min(1, missing);
const anchor = {
	quote: z
		.string()
		.max(6000, "That is too much to mark. Take less, or use the box under the text for all of it."),
	prefix: z.string().max(200),
	suffix: z.string().max(200),
};
const sourceFolder = (essayId: number) => join(dataDir(), "sources", String(essayId));

// ─── Pages ───────────────────────────────────────────────────────────────────

export const fetchToday = createServerFn({ method: "GET" }).handler(() => {
	readAnswers(db());
	// The menu remembers whether it was folded, so that a page never opens it first.
	return { ...todayView(db()), menu: getCookie("sidebar_state") !== "false" };
});
export const fetchIdeas = createServerFn({ method: "GET" }).handler(() => ideasView(db()));
export const fetchLessons = createServerFn({ method: "GET" }).handler(() => lessonsView(db()));
export const fetchEssay = createServerFn({ method: "GET" })
	.validator(z.object({ id }))
	.handler(({ data }) => {
		readAnswers(db());
		if (!db().select({ id: essays.id }).from(essays).where(eq(essays.id, data.id)).get())
			return null;
		const view = essayView(db(), data.id);
		return {
			...view,
			pending: view.state === "ready" || view.state === "published" ? pendingOnMaster() : null,
		};
	});
export type EssayPage = NonNullable<Awaited<ReturnType<typeof fetchEssay>>>;

// ─── Ideas and angles ────────────────────────────────────────────────────────

export const answerIdea = createServerFn({ method: "POST" })
	.validator(z.object({ id, answer: z.enum(["take", "maybe", "no"]), reason: text }))
	.handler(({ data }) => answer((d) => act.answerIdea(d, data.id, data.answer, data.reason)));
export const takeBackAnswer = createServerFn({ method: "POST" })
	.validator(z.object({ id, to: z.enum(["board", "maybe", "reserve"]) }))
	.handler(({ data }) => done((d) => act.takeBackAnswer(d, data.id, data.to)));
export const ownIdea = createServerFn({ method: "POST" })
	.validator(
		z.object({
			title: filled("Give it a name."),
			text: filled("Say what it is about."),
			type: EssayType,
		}),
	)
	.handler(({ data }) => answer((d) => act.ownIdea(d, data)));
export const moreIdeas = createServerFn({ method: "POST" }).handler(() =>
	done((d) => {
		enqueue(d, "ideas", { priority: PRIORITY.waited });
	}),
);
export const commentOnAngles = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, text: filled("Write what you think first.") }))
	.handler(({ data }) => done((d) => act.commentOnAngles(d, data.essayId, data.text)));
export const chooseAngle = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, angleId: id, note: text }))
	.handler(({ data }) =>
		done((d) =>
			act.chooseAngle(
				d,
				data.essayId,
				data.angleId,
				data.note,
				existsSync(join(sourceFolder(data.essayId), "interview.md")),
			),
		),
	);
export const addSource = createServerFn({ method: "POST" })
	.validator(
		z.object({
			essayId: id,
			kind: z.enum(["interview", "briefing"]),
			text: z
				.string()
				.trim()
				.min(1, "There is no text to add.")
				.max(400_000, "That is longer than 400,000 characters. Add the part that matters."),
		}),
	)
	.handler(({ data }) =>
		done((d) => {
			act.essayById(d, data.essayId);
			mkdirSync(sourceFolder(data.essayId), { recursive: true });
			writeFileSync(join(sourceFolder(data.essayId), `${data.kind}.md`), `${data.text}\n`);
		}),
	);
export const answerEvidence = createServerFn({ method: "POST" })
	.validator(
		z.object({
			essayId: id,
			answer: z.enum(["go", "go-changed", "change", "drop"]),
			note: text,
		}),
	)
	.handler(({ data }) => done((d) => act.answerEvidence(d, data.essayId, data.answer, data.note)));
export const dropEssay = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, reason: text }))
	.handler(({ data }) => done((d) => act.dropEssay(d, data.essayId, data.reason)));
export const takeUp = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id }))
	.handler(({ data }) => done((d) => act.takeUp(d, data.essayId)));

// ─── Reading ─────────────────────────────────────────────────────────────────

export const addComment = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, versionId: id, kind: CommentKind, comment: text, ...anchor }))
	.handler(({ data }) => answer((d) => ({ id: act.addComment(d, data.essayId, data) })));
export const answerQuestion = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, versionId: id, questionId: id, answer: text }))
	.handler(({ data }) => done((d) => act.answerQuestion(d, data.essayId, data)));
export const pickOpening = createServerFn({ method: "POST" })
	.validator(
		z.object({
			essayId: id,
			versionId: id,
			pick: z.enum(["first", "second", "neither"]),
			reason: text,
		}),
	)
	.handler(({ data }) => done((d) => act.pickOpening(d, data.essayId, data)));
export const lookBack = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, text }))
	.handler(({ data }) => answer((d) => act.lookBack(d, data.essayId, data.text)));
export const withdrawComment = createServerFn({ method: "POST" })
	.validator(z.object({ id }))
	.handler(({ data }) => done((d) => act.withdrawComment(d, data.id)));
export const sendComments = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id }))
	.handler(({ data }) => done((d) => act.sendComments(d, data.essayId)));
export const writeAgain = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id }))
	.handler(({ data }) => done((d) => act.writeAgain(d, data.essayId)));
export const fetchSource = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, ...anchor }))
	.handler(({ data }) => answer((d) => ({ markdown: act.sourceOf(d, data.essayId, data) })));
export const rewrite = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, versionId: id, replacement: text, comment: text, ...anchor }))
	.handler(({ data }) => done((d) => act.rewrite(d, data.essayId, data)));
export const answerPatches = createServerFn({ method: "POST" })
	.validator(
		z.object({
			essayId: id,
			answers: z.array(z.object({ id, take: z.boolean(), comment: text })).max(500),
		}),
	)
	.handler(({ data }) => answer((d) => act.answerPatches(d, data.essayId, data.answers)));
export const finishReading = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, versionId: id, seconds: z.number().int().min(0).max(86_400) }))
	.handler(({ data }) =>
		done((d) => act.finishReading(d, data.essayId, data.versionId, data.seconds)),
	);

// ─── Cover and publishing ────────────────────────────────────────────────────

export const changeCover = createServerFn({ method: "POST" })
	.validator(z.object({ id, change: filled("Say what to change.") }))
	.handler(({ data }) => done((d) => act.changeCover(d, data.id, data.change)));
export const newCovers = createServerFn({ method: "POST" })
	.validator(z.object({ essayId: id, reason: text }))
	.handler(({ data }) => done((d) => act.newCovers(d, data.essayId, data.reason)));
export const pickCover = createServerFn({ method: "POST" })
	.validator(
		z.object({
			id,
			alt: filled("Say what the picture shows."),
			caption: filled("The picture needs a caption."),
		}),
	)
	.handler(({ data }) =>
		done((d) => act.pickCover(d, data.id, { alt: data.alt, caption: data.caption })),
	);
export const saveDetails = createServerFn({ method: "POST" })
	.validator(
		z.object({
			essayId: id,
			title: filled("The essay needs a title.").max(200, "Keep the title under 200 characters."),
			description: filled("The essay needs a description.").max(
				1000,
				"Keep the description under 1,000 characters.",
			),
			category: z.enum([...CATEGORIES, ""]),
		}),
	)
	.handler(({ data }) => done((d) => act.saveDetails(d, data.essayId, data)));
export const publish = createServerFn({ method: "POST" })
	.validator(
		z.object({
			essayId: id,
			versionId: id,
			mark: z.string().length(64),
			slug: z.string().min(1, "The essay needs an address.").max(80, "The address is too long."),
		}),
	)
	.handler(({ data }) => done((d) => requestPublish(d, data.essayId, data)));

// ─── Lessons ─────────────────────────────────────────────────────────────────

export const answerRule = createServerFn({ method: "POST" })
	.validator(
		z.object({
			id,
			scope: z.enum(["here", "type", "always", "refuse"]),
			rule: text,
			anyway: z.boolean(),
		}),
	)
	.handler(({ data }) =>
		answer((d) => {
			const rule = decideRule(d, data.id, data);
			if (rule.status === "active" && rule.check === "model")
				enqueue(d, "replay", { payload: { ruleId: rule.id }, priority: PRIORITY.normal });
			return { status: rule.status };
		}),
	);
/** The old lessons come as one pile. Those that clash with a passage marked good stay to be read. */
export const acceptAll = createServerFn({ method: "POST" }).handler(() =>
	done((d) => {
		for (const r of d
			.select()
			.from(rules)
			.where(and(eq(rules.status, "proposed"), isNull(rules.essayId)))
			.all())
			decideRule(d, r.id, { scope: "always" });
		d.update(positions)
			.set({ status: "active", decidedAt: stamp() })
			.where(and(eq(positions.status, "proposed"), isNull(positions.essayId)))
			.run();
	}),
);
export const retireRule = createServerFn({ method: "POST" })
	.validator(z.object({ id }))
	.handler(({ data }) =>
		done((d) => {
			d.update(rules)
				.set({ status: "retired", decidedAt: stamp() })
				.where(eq(rules.id, data.id))
				.run();
		}),
	);
export const addRule = createServerFn({ method: "POST" })
	.validator(z.object({ rule: filled("Write the rule."), kind: CommentKind, pattern: text }))
	.handler(({ data }) =>
		done((d) => {
			if (data.pattern && !compile({ check: "code", pattern: data.pattern }))
				throw new act.Refused("That pattern is not a regular expression.");
			d.insert(rules)
				.values({
					rule: data.rule,
					kind: data.kind,
					scope: "always",
					check: data.pattern ? "code" : "model",
					pattern: data.pattern,
					status: "active",
					why: "Written by the owner.",
					decidedAt: stamp(),
				})
				.run();
		}),
	);
export const answerPosition = createServerFn({ method: "POST" })
	.validator(z.object({ id, keep: z.boolean(), position: text }))
	.handler(({ data }) =>
		done((d) => {
			d.update(positions)
				.set({
					status: data.keep ? "active" : "refused",
					decidedAt: stamp(),
					...(data.position ? { position: data.position } : {}),
				})
				.where(eq(positions.id, data.id))
				.run();
		}),
	);

// ─── Jobs ────────────────────────────────────────────────────────────────────

export const retryJob = createServerFn({ method: "POST" })
	.validator(z.object({ id }))
	.handler(({ data }) => done((d) => retry(d, data.id)));
export const cancelJob = createServerFn({ method: "POST" })
	.validator(z.object({ id }))
	.handler(({ data }) => done((d) => cancel(d, data.id)));
