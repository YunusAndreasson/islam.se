import { existsSync } from "node:fs";
import { join } from "node:path";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { type Db, dataDir } from "../db/client.ts";
import {
	angles,
	cases,
	checks,
	choices,
	covers,
	type EssayState,
	essays,
	ideas,
	type JobKind,
	jobEvents,
	jobs,
	messages,
	patches,
	positions,
	publications,
	rules,
	versions,
} from "../db/schema.ts";
import { digest, essayById, latest } from "./actions.ts";
import { minutes, sent, slugify } from "./article.ts";
import { ranked } from "./board.ts";
import { repeatRate, sourcesOf } from "./lessons.ts";
import { stamp } from "./queue.ts";
import { renderEssay } from "./render.ts";

/** What each page shows, as plain data. */

const STEP_OF: Record<EssayState, number> = {
	prepared: 0,
	angles: 0,
	evidence: 1,
	"evidence-ready": 1,
	writing: 2,
	reading: 3,
	revising: 3,
	cover: 4,
	ready: 5,
	publishing: 5,
	published: 6,
	dropped: 0,
};

const JOB_LABEL: Record<JobKind, string> = {
	ideas: "Finding ideas",
	angles: "Developing angles",
	evidence: "Checking the evidence",
	write: "Writing the essay",
	revise: "Answering your comments",
	cover: "Making the covers",
	"cover-edit": "Changing the cover",
	lessons: "Drawing the lessons",
	replay: "Trying a rule on old comments",
	checks: "Running the checks",
	embed: "Indexing comments",
};

export type JobView = ReturnType<typeof jobViews>[number];
function jobViews(
	db: Db,
	statuses: Array<"queued" | "running" | "waiting" | "failed">,
	essayId?: number,
) {
	return db
		.select({ job: jobs, title: essays.workingTitle })
		.from(jobs)
		.leftJoin(essays, eq(essays.id, jobs.essayId))
		.where(
			and(
				inArray(jobs.status, statuses),
				essayId === undefined ? undefined : eq(jobs.essayId, essayId),
			),
		)
		.orderBy(desc(eq(jobs.status, "running")), asc(jobs.priority), asc(jobs.id))
		.all()
		.map(({ job, title }) => {
			const last = db
				.select()
				.from(jobEvents)
				.where(eq(jobEvents.jobId, job.id))
				.orderBy(desc(jobEvents.id))
				.limit(1)
				.get();
			return {
				id: job.id,
				kind: job.kind,
				label: JOB_LABEL[job.kind],
				essayId: job.essayId,
				title: title ?? "",
				status: job.status,
				stage: last ? `${last.stage}: ${last.text}` : "",
				startedAt: job.startedAt,
				notBefore: job.notBefore,
				error: job.error,
			};
		});
}

const ACTIVE = ["queued", "running", "waiting"] as const;
const isBusy = (db: Db, essayId: number, kinds: JobKind[]) =>
	Boolean(
		db
			.select({ id: jobs.id })
			.from(jobs)
			.where(
				and(
					eq(jobs.essayId, essayId),
					inArray(jobs.kind, kinds),
					inArray(jobs.status, [...ACTIVE]),
				),
			)
			.get(),
	);

/** What the owner could do for an essay now, or null while the desk is working on it. */
function nextFor(db: Db, essay: typeof essays.$inferSelect): string | null {
	const has = (rows: unknown[]) => rows.length > 0;
	switch (essay.state) {
		case "angles":
			return !isBusy(db, essay.id, ["angles"]) &&
				has(db.select().from(angles).where(eq(angles.essayId, essay.id)).all())
				? "Choose an angle"
				: null;
		case "evidence-ready":
			return "Read the evidence";
		case "reading":
			return "Read the essay";
		case "revising":
			return isBusy(db, essay.id, ["revise"]) ? null : "Look at the changes";
		case "cover":
			return !isBusy(db, essay.id, ["cover", "cover-edit"]) &&
				has(
					db
						.select()
						.from(covers)
						.where(and(eq(covers.essayId, essay.id), eq(covers.status, "ready")))
						.all(),
				)
				? "Choose a cover"
				: null;
		case "ready":
			return "Publish";
		default:
			return null;
	}
}

export type TodayView = ReturnType<typeof todayView>;
export function todayView(db: Db) {
	const live = db
		.select()
		.from(essays)
		.where(
			inArray(essays.state, [
				"angles",
				"evidence",
				"evidence-ready",
				"writing",
				"reading",
				"revising",
				"cover",
				"ready",
				"publishing",
			]),
		)
		.orderBy(desc(essays.updatedAt))
		.all();
	const card = (e: (typeof live)[number]) => {
		const text = latest(db, e.id);
		return {
			id: e.id,
			title: e.workingTitle,
			type: e.type,
			step: STEP_OF[e.state],
			next: nextFor(db, e),
			minutes: text ? minutes(text.body) : null,
		};
	};
	const all = live.map(card);
	const due = db
		.select()
		.from(essays)
		.where(and(eq(essays.state, "published"), lte(essays.lookBackAt, stamp())))
		.all()
		.map((e) => ({ ...card(e), next: "Look back" }));
	return {
		waiting: [...all.filter((e) => e.next !== null), ...due],
		working: all.filter((e) => e.next === null),
		board: db.select().from(ideas).where(eq(ideas.status, "board")).all().length,
		lessons:
			db.select().from(rules).where(eq(rules.status, "proposed")).all().length +
			db.select().from(positions).where(eq(positions.status, "proposed")).all().length,
		jobs: jobViews(db, [...ACTIVE]),
		failed: jobViews(db, ["failed"]),
		published: db
			.select()
			.from(essays)
			.where(eq(essays.state, "published"))
			.orderBy(desc(essays.publishedAt))
			.limit(8)
			.all()
			.map((e) => ({ id: e.id, title: e.workingTitle, slug: e.slug, at: e.publishedAt })),
		// Dropped by the owner, not gone with an idea that was turned down.
		dropped: db
			.select({ id: essays.id, title: essays.workingTitle })
			.from(essays)
			.leftJoin(ideas, eq(ideas.id, essays.ideaId))
			.where(and(eq(essays.state, "dropped"), or(isNull(ideas.id), eq(ideas.status, "taken"))))
			.orderBy(desc(essays.updatedAt))
			.limit(30)
			.all(),
	};
}

type IdeasView = ReturnType<typeof ideasView>;
export type IdeaView = IdeasView["board"][number];
export function ideasView(db: Db) {
	const of = (...status: Array<(typeof ideas.$inferSelect)["status"]>) =>
		db.select().from(ideas).where(inArray(ideas.status, status)).orderBy(desc(ideas.id)).all();
	const prepared = new Set(
		db
			.select({ id: essays.ideaId })
			.from(essays)
			.innerJoin(angles, eq(angles.essayId, essays.id))
			.where(eq(essays.state, "prepared"))
			.all()
			.map((e) => e.id),
	);
	const show = (i: typeof ideas.$inferSelect) => ({ ...i, prepared: prepared.has(i.id) });
	const order = { top: 0, wild: 1, split: 2, owner: 3 } as const;
	return {
		board: ranked(of("board"))
			.sort((a, b) => order[a.slot ?? "top"] - order[b.slot ?? "top"])
			.map(show),
		maybe: of("maybe").map(show),
		reserve: ranked(of("reserve")).slice(0, 80).map(show),
		job: jobViews(db, [...ACTIVE, "failed"]).find((j) => j.kind === "ideas") ?? null,
	};
}

export function essayView(db: Db, id: number) {
	const essay = essayById(db, id);
	const version = latest(db, id);
	const written = db
		.select({ id: versions.id })
		.from(versions)
		.where(and(eq(versions.essayId, id), eq(versions.origin, "pipeline")))
		.orderBy(desc(versions.id))
		.get();
	const before = written
		? db
				.select({ id: versions.id })
				.from(versions)
				.where(and(eq(versions.essayId, id), lt(versions.id, written.id)))
				.orderBy(desc(versions.id))
				.get()
		: undefined;
	const idea = essay.ideaId
		? db.select().from(ideas).where(eq(ideas.id, essay.ideaId)).get()
		: undefined;
	const ownCases = db
		.select()
		.from(cases)
		.where(eq(cases.essayId, id))
		.orderBy(asc(cases.id))
		.all();
	const proposed = db
		.select()
		.from(patches)
		.where(and(eq(patches.essayId, id), inArray(patches.status, ["proposed", "blocked"])))
		.orderBy(asc(patches.id))
		.all()
		.filter((p) => p.versionId === version?.id);
	const strip = ({ embedding: _, ...c }: (typeof ownCases)[number]) => c;
	const publication = db
		.select()
		.from(publications)
		.where(eq(publications.essayId, id))
		.orderBy(desc(publications.id))
		.limit(1)
		.get();
	return {
		id,
		title: essay.workingTitle,
		type: essay.type,
		state: essay.state,
		step: STEP_OF[essay.state],
		slug: essay.slug ?? (version ? slugify(version.title) : ""),
		category: essay.category ?? "",
		publishedAt: essay.publishedAt,
		lookBack: essay.lookBackAt !== null && essay.lookBackAt <= stamp(),
		busy: jobViews(db, [...ACTIVE], id),
		failed: jobViews(db, ["failed"], id),
		log: db
			.select({ stage: jobEvents.stage, text: jobEvents.text, at: jobEvents.createdAt })
			.from(jobEvents)
			.innerJoin(jobs, eq(jobs.id, jobEvents.jobId))
			.where(eq(jobs.essayId, id))
			.orderBy(desc(jobEvents.id))
			.limit(30)
			.all(),
		idea: idea
			? {
					claim: idea.claim,
					seedText: idea.seedText,
					seedWhere: idea.seedWhere,
					whyNew: idea.whyNew,
					whoObjects: idea.whoObjects,
					challenges: idea.challenges,
					standing: idea.standing,
				}
			: null,
		angleId: essay.angleId,
		angles: db
			.select()
			.from(angles)
			.where(eq(angles.essayId, id))
			.orderBy(desc(angles.round), asc(angles.id))
			.all(),
		messages: db
			.select()
			.from(messages)
			.where(eq(messages.essayId, id))
			.orderBy(asc(messages.id))
			.all(),
		sources: ["interview.md", "briefing.md"].filter((f) =>
			existsSync(join(dataDir(), "sources", String(id), f)),
		),
		assignment: essay.assignment ?? null,
		evidence: essay.evidence ?? null,
		text: version
			? {
					versionId: version.id,
					n: version.n,
					origin: version.origin,
					title: version.title,
					description: version.description,
					mark: digest(version),
					minutes: minutes(version.body),
					...renderEssay(version.body),
				}
			: null,
		versions: db
			.select({ n: versions.n, origin: versions.origin, at: versions.createdAt })
			.from(versions)
			.where(eq(versions.essayId, id))
			.orderBy(asc(versions.n))
			.all(),
		// The passage is found again in the text on screen, so old comments fall away by themselves.
		comments: ownCases
			.filter((c) => c.status === "open" || (c.kind === "good" && c.status !== "withdrawn"))
			.map(strip),
		answered: ownCases.filter((c) => c.status === "answered").map(strip),
		/** What came of the comments the essay was last written again from. */
		rewrittenFrom: ownCases
			.filter((c) => c.reply && c.status === "accepted" && !c.after && c.versionId === before?.id)
			.map(strip),
		patches: proposed,
		questions: (essay.questions ?? []).filter((q) => q.answer === null),
		openings:
			essay.openings?.picked === null && essay.openings.versionId === version?.id
				? [essay.openings.first, essay.openings.first === "desk" ? "other" : "desk"].map(
						(by) =>
							renderEssay(
								(essay.openings?.[by as "desk" | "other"] ?? "").replace(/\[\^[^\]]+\]/g, ""),
							).html,
					)
				: null,
		// What was changed after the pipeline finished and before the owner read it.
		settled: db
			.select({
				id: patches.id,
				original: patches.original,
				replacement: patches.replacement,
				reason: patches.reason,
				blockedFor: patches.blockedFor,
			})
			.from(patches)
			.innerJoin(versions, eq(versions.id, patches.versionId))
			.where(
				and(
					eq(patches.essayId, id),
					inArray(patches.status, ["accepted", "blocked"]),
					inArray(versions.origin, ["pipeline", "settled"]),
					gte(versions.id, written?.id ?? 0),
					isNull(patches.caseId),
				),
			)
			.orderBy(asc(patches.id))
			.all(),
		covers: db.select().from(covers).where(eq(covers.essayId, id)).orderBy(desc(covers.id)).all(),
		coverId: essay.coverId,
		checks: version ? db.select().from(checks).where(eq(checks.versionId, version.id)).all() : [],
		publication: publication ?? null,
		/** What is live is what is on the page. */
		asPublished:
			publication?.status === "live" &&
			publication.versionId === version?.id &&
			publication.request === sent(essay),
	};
}

export type LessonsView = ReturnType<typeof lessonsView>;
export function lessonsView(db: Db) {
	const all = db.select().from(rules).orderBy(desc(rules.id)).all();
	const show = (r: (typeof all)[number]) => ({
		...r,
		cases: sourcesOf(db, r.id).map((c) => ({
			id: c.id,
			quote: c.quote,
			comment: c.comment,
			before: c.before,
			after: c.after,
			slug: c.slug,
			essayId: c.essayId,
		})),
	});
	const settled = db.select().from(positions).orderBy(desc(positions.id)).all();
	return {
		proposed: all.filter((r) => r.status === "proposed").map(show),
		waiting: all.filter((r) => r.status === "waiting").map(show),
		active: all.filter((r) => r.status === "active").map(show),
		off: all.filter((r) => r.status === "retired" || r.status === "refused").map(show),
		positions: settled.filter((p) => p.status === "active"),
		proposedPositions: settled.filter((p) => p.status === "proposed"),
		repeats: repeatRate(db),
		openings: db
			.select({ by: choices.madeBy })
			.from(choices)
			.where(and(eq(choices.kind, "opening"), eq(choices.taken, true)))
			.all()
			.map((c) => c.by),
		cases: db.select({ id: cases.id }).from(cases).all().length,
	};
}
