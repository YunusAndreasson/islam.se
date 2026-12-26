import { sql } from "drizzle-orm";
// biome-ignore lint/suspicious/noDeprecatedImports: only the old call form is deprecated, not primaryKey({ columns }).
import { blob, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type {
	Assignment,
	CoverCheck,
	EssayType,
	EvidencePage,
	Openings,
	OwnerQuestion,
} from "../desk/contracts.ts";

/**
 * Everything the desk knows. This database is private: it holds the owner's comments,
 * settled positions, rejected ideas and unpublished drafts, and the repository is public.
 * Nothing here is ever written under the repo (scripts/redaktion/publish.py copies out one
 * finished essay and its picture, and nothing else).
 */

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
const createdAt = () => text("created_at").notNull().default(now);

export const ideas = sqliteTable(
	"ideas",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		batch: text("batch").notNull(),
		direction: text("direction").notNull(),
		title: text("title").notNull(),
		claim: text("claim").notNull(),
		seedKind: text("seed_kind").notNull(),
		seedText: text("seed_text").notNull(),
		seedWhere: text("seed_where").notNull(),
		whyNew: text("why_new").notNull(),
		whoObjects: text("who_objects").notNull(),
		challenges: text("challenges").notNull(),
		standing: text("standing").notNull(),
		type: text("type").$type<EssayType>().notNull(),
		touches: text("touches", { mode: "json" })
			.$type<Array<{ slug: string; how: string }>>()
			.notNull(),
		/** Wins and losses in the blind pairs, each pair read in both orders. */
		wins: integer("wins").notNull().default(0),
		losses: integer("losses").notNull().default(0),
		splits: integer("splits").notNull().default(0),
		/** top, wild, split: why it is on the board. Null for the ones that stayed off it. */
		slot: text("slot").$type<"top" | "wild" | "split" | "owner">(),
		status: text("status")
			.$type<"unranked" | "board" | "reserve" | "maybe" | "no" | "taken">()
			.notNull()
			.default("unranked"),
		ownerNote: text("owner_note").notNull().default(""),
		decidedAt: text("decided_at"),
		createdAt: createdAt(),
	},
	(t) => [index("ideas_status").on(t.status), index("ideas_batch").on(t.batch)],
);

export type EssayState =
	/** Angles made ahead for an idea the owner has not answered yet. Not shown as an essay. */
	| "prepared"
	| "angles"
	| "evidence"
	| "evidence-ready"
	| "writing"
	| "reading"
	| "revising"
	| "cover"
	| "ready"
	| "publishing"
	| "published"
	| "dropped";

export const essays = sqliteTable(
	"essays",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		ideaId: integer("idea_id").references(() => ideas.id),
		/** What the desk calls it until the essay has its own title. */
		workingTitle: text("working_title").notNull(),
		type: text("type").$type<EssayType>().notNull(),
		state: text("state").$type<EssayState>().notNull().default("angles"),
		angleId: integer("angle_id"),
		assignment: text("assignment", { mode: "json" }).$type<Assignment>(),
		evidence: text("evidence", { mode: "json" }).$type<EvidencePage>(),
		/** What only the owner can decide about the finished text. Null until it was looked for. */
		questions: text("questions", { mode: "json" }).$type<OwnerQuestion[]>(),
		/** Set when the essay came with a second opening to choose between. */
		openings: text("openings", { mode: "json" }).$type<Openings>(),
		runDir: text("run_dir"),
		slug: text("slug"),
		category: text("category"),
		coverId: integer("cover_id"),
		/** Which author prompt wrote it: "new" or "old", for the blind trial. */
		promptSet: text("prompt_set").$type<"new" | "old">().notNull().default("new"),
		publishedAt: text("published_at"),
		publishedCommit: text("published_commit"),
		lookBackAt: text("look_back_at"),
		createdAt: createdAt(),
		updatedAt: text("updated_at").notNull().default(now),
	},
	(t) => [index("essays_state").on(t.state)],
);

export const angles = sqliteTable(
	"angles",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		essayId: integer("essay_id")
			.notNull()
			.references(() => essays.id),
		round: integer("round").notNull(),
		name: text("name").notNull(),
		claim: text("claim").notNull(),
		objection: text("objection").notNull(),
		opening: text("opening").notNull(),
		type: text("type").$type<EssayType>().notNull(),
		buildsOn: text("builds_on", { mode: "json" })
			.$type<Array<{ slug: string; how: string }>>()
			.notNull(),
		sources: text("sources", { mode: "json" }).$type<string[]>().notNull(),
		leavesOut: text("leaves_out").notNull(),
		createdAt: createdAt(),
	},
	(t) => [index("angles_essay").on(t.essayId, t.round)],
);

/** The conversation about the approach, in order. */
export const messages = sqliteTable(
	"messages",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		essayId: integer("essay_id")
			.notNull()
			.references(() => essays.id),
		round: integer("round").notNull(),
		author: text("author").$type<"owner" | "desk">().notNull(),
		text: text("text").notNull(),
		createdAt: createdAt(),
	},
	(t) => [index("messages_essay").on(t.essayId)],
);

/** Every state the essay has been in. A version is never changed; a revision adds one. */
export const versions = sqliteTable(
	"versions",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		essayId: integer("essay_id")
			.notNull()
			.references(() => essays.id),
		n: integer("n").notNull(),
		title: text("title").notNull(),
		description: text("description").notNull(),
		body: text("body").notNull(),
		/** What made this version: the pipeline, a round of comments, a hand edit. */
		origin: text("origin")
			.$type<"pipeline" | "settled" | "rules" | "opening" | "revision" | "hand">()
			.notNull(),
		createdAt: createdAt(),
	},
	(t) => [index("versions_essay").on(t.essayId, t.n)],
);

/**
 * The owner's comments, word for word. A trigger in the first migration refuses any change
 * to what was said and about which passage; only the outcome columns can be filled in.
 */
export const cases = sqliteTable(
	"cases",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		source: text("source").$type<"comment" | "harvest" | "import">().notNull(),
		essayId: integer("essay_id").references(() => essays.id),
		versionId: integer("version_id").references(() => versions.id),
		/** The published slug, for cases that come from before the desk. */
		slug: text("slug"),
		essayType: text("essay_type").$type<EssayType>(),
		kind: text("kind").$type<"swedish" | "position" | "fact" | "structure" | "good">().notNull(),
		/** The commented words, and enough around them to find the place again. */
		quote: text("quote").notNull(),
		prefix: text("prefix").notNull().default(""),
		suffix: text("suffix").notNull().default(""),
		comment: text("comment").notNull(),
		status: text("status")
			.$type<"open" | "answered" | "accepted" | "withdrawn">()
			.notNull()
			.default("open"),
		reply: text("reply").notNull().default(""),
		before: text("before").notNull().default(""),
		after: text("after").notNull().default(""),
		meaningChanged: integer("meaning_changed", { mode: "boolean" }).notNull().default(false),
		/** The rule this case repeats, when it is something the owner had already said. */
		repeatsRuleId: integer("repeats_rule_id"),
		embedding: blob("embedding", { mode: "buffer" }),
		createdAt: createdAt(),
	},
	(t) => [index("cases_essay").on(t.essayId), index("cases_kind").on(t.kind, t.status)],
);

/** One proposed change, kept beside the text it would change until the owner takes it. */
export const patches = sqliteTable(
	"patches",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		essayId: integer("essay_id")
			.notNull()
			.references(() => essays.id),
		versionId: integer("version_id")
			.notNull()
			.references(() => versions.id),
		caseId: integer("case_id").references(() => cases.id),
		ruleId: integer("rule_id"),
		original: text("original").notNull(),
		replacement: text("replacement").notNull(),
		reason: text("reason").notNull(),
		meaningChanged: integer("meaning_changed", { mode: "boolean" }).notNull().default(false),
		status: text("status")
			.$type<"proposed" | "accepted" | "refused" | "blocked">()
			.notNull()
			.default("proposed"),
		/** Why the guards stopped it, when they did. */
		blockedFor: text("blocked_for").notNull().default(""),
		/** Once a changed claim has been held against the sources: "holds", or what is wrong. */
		checked: text("checked").notNull().default(""),
		createdAt: createdAt(),
	},
	(t) => [index("patches_essay").on(t.essayId, t.status)],
);

export const rules = sqliteTable(
	"rules",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		rule: text("rule").notNull(),
		exceptions: text("exceptions").notNull().default(""),
		why: text("why").notNull().default(""),
		kind: text("kind").$type<"swedish" | "position" | "fact" | "structure" | "good">().notNull(),
		scope: text("scope").$type<"here" | "type" | "always">().notNull(),
		essayType: text("essay_type").$type<EssayType>(),
		check: text("check_kind").$type<"code" | "model" | "guidance">().notNull(),
		pattern: text("pattern").notNull().default(""),
		/** proposed: the owner has not answered. waiting: confirmed, needs a second essay. */
		status: text("status")
			.$type<"proposed" | "waiting" | "active" | "retired" | "refused">()
			.notNull(),
		/** What the replay on old cases said before the rule went live. */
		replay: text("replay", { mode: "json" }).$type<{
			caught: number[];
			missed: number[];
			falseAlarms: number[];
		}>(),
		hits: integer("hits").notNull().default(0),
		falseAlarms: integer("false_alarms").notNull().default(0),
		essayId: integer("essay_id").references(() => essays.id),
		createdAt: createdAt(),
		decidedAt: text("decided_at"),
	},
	(t) => [index("rules_status").on(t.status)],
);

export const ruleCases = sqliteTable(
	"rule_cases",
	{
		ruleId: integer("rule_id")
			.notNull()
			.references(() => rules.id),
		caseId: integer("case_id")
			.notNull()
			.references(() => cases.id),
	},
	(t) => [primaryKey({ columns: [t.ruleId, t.caseId] })],
);

/** What the owner has settled in substance. Read from the idea stage on. */
export const positions = sqliteTable("positions", {
	id: integer("id").primaryKey({ autoIncrement: true }),
	topic: text("topic").notNull(),
	position: text("position").notNull(),
	reason: text("reason").notNull(),
	status: text("status").$type<"proposed" | "active" | "retired" | "refused">().notNull(),
	essayId: integer("essay_id").references(() => essays.id),
	createdAt: createdAt(),
	decidedAt: text("decided_at"),
});

/** What was picked and what was passed over: ideas, angles, openings, pictures. */
export const choices = sqliteTable("choices", {
	id: integer("id").primaryKey({ autoIncrement: true }),
	kind: text("kind").$type<"idea" | "angle" | "opening" | "cover">().notNull(),
	essayId: integer("essay_id").references(() => essays.id),
	/** The option in short, so later prompts can read it without the row it came from. */
	option: text("option").notNull(),
	taken: integer("taken", { mode: "boolean" }).notNull(),
	reason: text("reason").notNull().default(""),
	/** Which model made it. Never shown before the choice. */
	madeBy: text("made_by").notNull().default(""),
	createdAt: createdAt(),
});

export const covers = sqliteTable(
	"covers",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		essayId: integer("essay_id")
			.notNull()
			.references(() => essays.id),
		/** The picture this one is an edit of. */
		parentId: integer("parent_id"),
		idea: text("idea").notNull(),
		brief: text("brief").notNull(),
		alt: text("alt").notNull(),
		caption: text("caption").notNull(),
		/** File name under the essay's cover folder; null until the picture is made. */
		file: text("file"),
		check: text("check_result", { mode: "json" }).$type<CoverCheck>(),
		status: text("status")
			.$type<"making" | "ready" | "failed" | "picked" | "refused">()
			.notNull()
			.default("making"),
		error: text("error").notNull().default(""),
		createdAt: createdAt(),
	},
	(t) => [index("covers_essay").on(t.essayId)],
);

export const JOB_KINDS = [
	"ideas",
	"angles",
	"evidence",
	"write",
	"revise",
	"cover",
	"cover-edit",
	"lessons",
	"replay",
	"checks",
	"embed",
] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export const jobs = sqliteTable(
	"jobs",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		kind: text("kind").$type<JobKind>().notNull(),
		essayId: integer("essay_id").references(() => essays.id),
		payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
		status: text("status")
			.$type<"queued" | "running" | "waiting" | "done" | "failed" | "cancelled">()
			.notNull()
			.default("queued"),
		/** Lower runs first. What the owner waits for beats what is prepared ahead. */
		priority: integer("priority").notNull().default(5),
		attempts: integer("attempts").notNull().default(0),
		notBefore: text("not_before"),
		stage: text("stage").notNull().default(""),
		error: text("error").notNull().default(""),
		startedAt: text("started_at"),
		finishedAt: text("finished_at"),
		createdAt: createdAt(),
	},
	(t) => [index("jobs_status").on(t.status, t.priority, t.id), index("jobs_essay").on(t.essayId)],
);

export const jobEvents = sqliteTable(
	"job_events",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		jobId: integer("job_id")
			.notNull()
			.references(() => jobs.id),
		stage: text("stage").notNull(),
		text: text("text").notNull(),
		createdAt: createdAt(),
	},
	(t) => [index("job_events_job").on(t.jobId)],
);

/** That a person read a text to its end, and which version of it. */
export const readings = sqliteTable("readings", {
	id: integer("id").primaryKey({ autoIncrement: true }),
	essayId: integer("essay_id")
		.notNull()
		.references(() => essays.id),
	versionId: integer("version_id")
		.notNull()
		.references(() => versions.id),
	seconds: integer("seconds").notNull(),
	createdAt: createdAt(),
});

/** Results of the checks that cost no tokens, by version. */
export const checks = sqliteTable(
	"checks",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		essayId: integer("essay_id")
			.notNull()
			.references(() => essays.id),
		versionId: integer("version_id")
			.notNull()
			.references(() => versions.id),
		name: text("name").notNull(),
		ok: integer("ok", { mode: "boolean" }).notNull(),
		blocking: integer("blocking", { mode: "boolean" }).notNull(),
		detail: text("detail").notNull(),
		createdAt: createdAt(),
	},
	(t) => [index("checks_version").on(t.versionId)],
);

/** The publish script's answers, read back from its result file. */
export const publications = sqliteTable("publications", {
	id: integer("id").primaryKey({ autoIncrement: true }),
	essayId: integer("essay_id")
		.notNull()
		.references(() => essays.id),
	versionId: integer("version_id")
		.notNull()
		.references(() => versions.id),
	request: text("request").notNull(),
	status: text("status")
		.$type<"requested" | "pushed" | "live" | "failed">()
		.notNull()
		.default("requested"),
	message: text("message").notNull().default(""),
	createdAt: createdAt(),
	updatedAt: text("updated_at").notNull().default(now),
});

export const settings = sqliteTable("settings", {
	key: text("key").primaryKey(),
	value: text("value").notNull(),
});
