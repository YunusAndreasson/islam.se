import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	applyTextPatches,
	ContentOrchestrator,
	type Draft,
	type FactCheckOutput,
	loadSourceDocs,
	newMisspellings,
	RESEARCH_ALLOWED_TOOLS,
	type ResearchOutput,
	readPublishedEssays,
	slugify as runSlug,
	type TextPatch,
} from "@islam-se/orchestrator";
import { generateLocalEmbedding } from "@islam-se/quotes";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { type Db, dataDir } from "../db/client.ts";
import {
	angles,
	cases,
	choices,
	covers,
	essays,
	ideas,
	messages,
	patches,
	positions,
	rules,
	versions,
} from "../db/schema.ts";
import { enclosingBlocks, locate, plainText } from "../desk/anchor.ts";
import { cleanBody } from "../desk/article.ts";
import { pairs, pickBoard, ranked } from "../desk/board.ts";
import {
	AngleRound,
	Assignment,
	ChangedClaims,
	ColdReading,
	CoverPlan,
	type EssayType,
	EvidencePage,
	IdeaBatch,
	type IdeaDraft,
	LastLook,
	LessonProposal,
	Mended,
	OtherOpening,
	PairVerdict,
	Revision,
	Rework,
	RuleCheck,
} from "../desk/contracts.ts";
import {
	codeHits,
	describeCase,
	describeRule,
	fileProposals,
	goodCases,
	isClean,
	lessonBlocks,
	rulesFor,
	similarCases,
	sourcesOf,
	toBlob,
} from "../desk/lessons.ts";
import { misfit, splitOpening, unfit, withOpening } from "../desk/opening.ts";
import { enqueue, type Job, note, PRIORITY, stamp } from "../desk/queue.ts";
import { tidy } from "../desk/tidy.ts";
import { houseWords, stillUnknown, swedishPart } from "../desk/words.ts";
import { runChecks } from "./checks.ts";
import { makeCover } from "./cover.ts";
import { askAstra, askClaude, inParallel, raise, UsageLimit } from "./models.ts";
import { articlesDir, newPrompts, publicRepo, runsDir } from "./paths.ts";
import { type Direction, directions, essayIndex, essaysInFull } from "./seeds.ts";

type Essay = typeof essays.$inferSelect;
type Step = (db: Db, job: Job) => Promise<void>;

const essayOf = (db: Db, job: Job): Essay => {
	const row = job.essayId
		? db.select().from(essays).where(eq(essays.id, job.essayId)).get()
		: undefined;
	if (!row) throw new Error(`Job ${job.id} names no essay.`);
	return row;
};
const setEssay = (db: Db, id: number, values: Partial<typeof essays.$inferInsert>) =>
	db
		.update(essays)
		.set({ ...values, updatedAt: stamp() })
		// An essay dropped while a job was running does not come back when the job is done.
		.where(and(eq(essays.id, id), values.state ? ne(essays.state, "dropped") : undefined))
		.run();
const latestVersion = (db: Db, essayId: number) =>
	db
		.select()
		.from(versions)
		.where(eq(versions.essayId, essayId))
		.orderBy(desc(versions.n))
		.limit(1)
		.get();
const recipe = (type: EssayType): string => {
	const path = join(newPrompts, "recept", `${type}.md`);
	return existsSync(path) ? readFileSync(path, "utf8").trim() : "";
};
const positionsText = (db: Db): string =>
	db
		.select()
		.from(positions)
		.where(eq(positions.status, "active"))
		.all()
		.map((p) => `- ${p.topic}: ${p.position} (${p.reason})`)
		.join("\n");
const choicesText = (db: Db, kind: "idea" | "angle" | "opening" | "cover", max = 40): string =>
	db
		.select()
		.from(choices)
		.where(eq(choices.kind, kind))
		.orderBy(desc(choices.id))
		.limit(max)
		.all()
		.map(
			(c) =>
				`- ${c.taken ? "TAKEN" : "PASSED OVER"}: ${c.option}${c.reason ? `\n  The owner: ${c.reason}` : ""}`,
		)
		.join("\n");

/** Add a version and make it the one the owner reads. */
function addVersion(
	db: Db,
	essayId: number,
	text: { title: string; description: string; body: string },
	origin: (typeof versions.$inferInsert)["origin"],
): number {
	const n = (latestVersion(db, essayId)?.n ?? 0) + 1;
	return db
		.insert(versions)
		.values({ essayId, n, origin, ...text, body: tidy(text.body) })
		.returning()
		.get().id;
}

// ─── Ideas ───────────────────────────────────────────────────────────────────

const ideaCard = (i: typeof ideas.$inferSelect) =>
	`Claim: ${i.claim}\nStarts from: ${i.seedText} (${i.seedWhere})\nWhat is new: ${i.whyNew}\nChallenges: ${i.challenges}\nWho objects: ${i.whoObjects}`;

const proposeIdeas: Step = async (db, job) => {
	const batch = stamp(Date.parse(job.createdAt)).slice(0, 16);
	const shared = {
		published_essays: essayIndex(),
		positions: positionsText(db),
		past_choices: choicesText(db, "idea"),
	};
	// Each direction is stored as it comes in, so a job that is parked keeps what it has.
	const done = new Set(
		db
			.select({ d: ideas.direction })
			.from(ideas)
			.where(eq(ideas.batch, batch))
			.all()
			.map((r) => r.d),
	);
	const search = async (d: Direction): Promise<void> => {
		const ask = {
			what: `Ideas (${d.key})`,
			prompt: "ideer.md",
			inputs: { direction: d.brief, seeds: d.seeds(), ...shared },
			schema: IdeaBatch,
		};
		const found =
			d.by === "astra"
				? await askAstra({ ...ask, effort: "high" })
				: await askClaude({ ...ask, tools: RESEARCH_ALLOWED_TOOLS, timeout: 40 * 60_000 });
		db.transaction(() => {
			for (const i of found.ideas)
				db.insert(ideas)
					.values(ideaRow(i, batch, d.key))
					.run();
		});
	};
	await inParallel(
		directions().filter((d) => !done.has(d.key)),
		2,
		async (d) => {
			note(db, job.id, "Finding ideas", d.key);
			try {
				await search(d);
			} catch (error) {
				if (error instanceof UsageLimit) throw error;
				// One direction that fails costs its eight ideas, not the other thirty.
				note(db, job.id, "One direction failed", `${d.key}: ${error}`);
			}
		},
	);

	let field = db
		.select()
		.from(ideas)
		.where(and(eq(ideas.batch, batch), eq(ideas.status, "unranked")))
		.all();
	if (field.length === 0) throw new Error("No direction gave any ideas. The log says why.");
	const rounds = 3;
	for (let round = 1; round <= rounds && field.length > 6; round++) {
		note(db, job.id, "Comparing ideas", `Round ${round} of ${rounds}, ${field.length} ideas`);
		await inParallel(pairs(field), 3, async ([a, b]) => {
			const input = (first: typeof a, second: typeof a) => ({
				idea: `A\n${ideaCard(first)}\n\nB\n${ideaCard(second)}`,
				published_essays: shared.published_essays,
				past_choices: shared.past_choices,
			});
			const ask = { what: "Comparing ideas", prompt: "ideer-par.md", schema: PairVerdict };
			const [one, two] = await Promise.all([
				askAstra({ ...ask, inputs: input(a, b), effort: "medium" }),
				askClaude({ ...ask, inputs: input(b, a), effort: "medium" }),
			]);
			const first = one.winner === "A" ? a : b;
			const second = two.winner === "A" ? b : a;
			const add = (id: number, key: "wins" | "losses" | "splits") => {
				const row = db.select().from(ideas).where(eq(ideas.id, id)).get();
				if (row)
					db.update(ideas)
						.set({ [key]: row[key] + 1 })
						.where(eq(ideas.id, id))
						.run();
			};
			if (first === second) {
				add(first.id, "wins");
				add(first === a ? b.id : a.id, "losses");
			} else {
				add(a.id, "splits");
				add(b.id, "splits");
			}
		});
		const ids = field.map((i) => i.id);
		field = ranked(db.select().from(ideas).where(inArray(ideas.id, ids)).all());
		if (round < rounds) field = field.slice(0, Math.max(12, Math.ceil(field.length / 2)));
	}

	const all = db
		.select()
		.from(ideas)
		.where(and(eq(ideas.batch, batch), eq(ideas.status, "unranked")))
		.all();
	const { top, wild, split } = pickBoard(all);
	db.transaction(() => {
		// The last board's unanswered ideas step back; nothing is thrown away.
		db.update(ideas)
			.set({ status: "reserve" })
			.where(and(eq(ideas.status, "board"), ne(ideas.batch, batch)))
			.run();
		for (const i of all) {
			const slot = top.includes(i.id)
				? "top"
				: i.id === wild
					? "wild"
					: i.id === split
						? "split"
						: null;
			db.update(ideas)
				.set({ slot, status: slot ? "board" : "reserve" })
				.where(eq(ideas.id, i.id))
				.run();
		}
	});
};

const ideaRow = (i: IdeaDraft, batch: string, direction: string): typeof ideas.$inferInsert => ({
	batch,
	direction,
	title: i.title,
	claim: i.claim,
	seedKind: i.seed.kind,
	seedText: i.seed.text,
	seedWhere: i.seed.where,
	whyNew: i.whyNew,
	whoObjects: i.whoObjects,
	challenges: i.challenges,
	standing: i.standing,
	type: i.type,
	touches: i.touches,
});

// ─── Angles ──────────────────────────────────────────────────────────────────

const angleText = (a: typeof angles.$inferSelect) =>
	[
		`${a.name}: ${a.claim}`,
		`Hardest objection: ${a.objection}`,
		`Leaves out: ${a.leavesOut}`,
		`Builds on: ${a.buildsOn.map((b) => `${b.slug} (${b.how})`).join("; ") || "nothing earlier"}`,
		`Sources: ${a.sources.join("; ")}`,
		`Opening: ${a.opening}`,
	].join("\n");

const proposeAngles: Step = async (db, job) => {
	const essay = essayOf(db, job);
	const idea = essay.ideaId
		? db.select().from(ideas).where(eq(ideas.id, essay.ideaId)).get()
		: undefined;
	const earlier = db
		.select()
		.from(angles)
		.where(eq(angles.essayId, essay.id))
		.orderBy(asc(angles.id))
		.all();
	const talk = db
		.select()
		.from(messages)
		.where(eq(messages.essayId, essay.id))
		.orderBy(asc(messages.id))
		.all();
	const round = (earlier.at(-1)?.round ?? 0) + 1;
	note(db, job.id, "Developing angles", `Round ${round}`);
	const found = await askClaude({
		what: "Angles",
		prompt: "vinklar.md",
		inputs: {
			idea: idea
				? `${idea.title}\n${ideaCard(idea)}\nStanding: ${idea.standing}\nOwner's note: ${idea.ownerNote || "none"}`
				: essay.workingTitle,
			previous_round: earlier
				.filter((a) => a.round === round - 1)
				.map((a) => `[${a.id}] ${angleText(a)}`)
				.join("\n\n"),
			owner_comments: talk
				.map((m) => `${m.author === "owner" ? "Owner" : "Desk"}: ${m.text}`)
				.join("\n\n"),
			recipe: recipe(essay.type),
			positions: positionsText(db),
			past_choices: choicesText(db, "angle", 20),
			earlier_essays: essaysInFull(idea?.touches.map((t) => t.slug) ?? []),
			published_essays: essayIndex(),
		},
		schema: AngleRound,
		tools: RESEARCH_ALLOWED_TOOLS,
		effort: "xhigh",
		timeout: 40 * 60_000,
	});
	db.transaction(() => {
		for (const a of found.angles)
			db.insert(angles)
				.values({ essayId: essay.id, round, ...a })
				.run();
		if (found.reply.trim())
			db.insert(messages)
				.values({ essayId: essay.id, round, author: "desk", text: found.reply })
				.run();
	});
};

// ─── Evidence and writing ────────────────────────────────────────────────────

/** The run's fixed topic: it names the run folder, and `resume` needs the same one. */
type Version = typeof versions.$inferSelect;
const topicOf = (essay: Essay) => `essa-${essay.id}-${essay.angleId ?? 0}`;

async function probesFor(texts: string[]): Promise<Float32Array[]> {
	const out: Float32Array[] = [];
	for (const text of texts.filter((t) => t.trim()).slice(0, 12))
		out.push(await generateLocalEmbedding(text.slice(0, 1500), "query"));
	return out;
}

/** The pipeline's stages in the words of the log. */
const STAGE_NAMES: Record<string, string> = {
	research: "Research",
	factCheck: "Fact-check",
	authoring: "First draft",
	deepen: "Second draft",
	ground: "Looking for abstractions",
	review: "Review",
	polish: "Polish",
	swedishVoice: "Swedish",
	figures: "Tables and charts",
};

async function pipeline(
	db: Db,
	job: Job,
	essay: Essay,
	brief: Assignment,
	again?: Version,
): Promise<ContentOrchestrator> {
	const lessons = lessonBlocks(
		db,
		essay,
		await probesFor([brief.thesis, brief.angle.slice(0, 1200)]),
	);
	const picked = choicesText(db, "opening", 8);
	if (picked)
		lessons.writing = `${lessons.writing}\n\n<opening_choices>\nRedaktören har valt mellan två öppningar till samma essä utan att veta vem som skrev vilken. Se vad de valda har gemensamt, och kopiera ingen av dem.\n\n${picked}\n</opening_choices>`;
	const own = (name: string) => join(newPrompts, name);
	const sources = join(dataDir(), "sources", String(essay.id));
	const supplied = existsSync(sources)
		? loadSourceDocs(
				["interview.md", "briefing.md"].map((f) => join(sources, f)).filter((f) => existsSync(f)),
			)
		: [];
	return new ContentOrchestrator({
		outputDir: runsDir(),
		publish: false,
		quiet: true,
		// Without Astra the run would go on alone and say so only in a log. Here it stops,
		// waits out a usage limit and resumes.
		codex: { required: true },
		recipe: recipe(brief.type),
		lessons,
		rework:
			essay.promptSet === "new" || again
				? (draft) =>
						rework(db, job, essay, brief, draft, `${lessons.writing}\n\n${lessons.language}`, again)
				: undefined,
		sourceDocs: supplied,
		promptOverrides:
			essay.promptSet === "new"
				? {
						"author.md": own("author.md"),
						"swedish-voice.md": own("swedish-voice.md"),
						"polish.md": own("polish.md"),
						"reviewer.md": own("reviewer.md"),
					}
				: undefined,
		onStageChange: (p) => {
			const stage = STAGE_NAMES[p.stage] ?? p.stage;
			if (p.status === "running") note(db, job.id, stage, p.summary ?? "started");
			else
				note(
					db,
					job.id,
					stage,
					`${p.status}${p.summary ? `: ${p.summary}` : ""}${p.error ? `: ${p.error}` : ""}`,
				);
		},
	});
}

const readRunText = (essay: Essay, file: string): string | null => {
	const path = join(runsDir(), runSlug(topicOf(essay)), file);
	return existsSync(path) ? readFileSync(path, "utf8") : null;
};
const readRun = <T>(essay: Essay, file: string): T | null => {
	const text = readRunText(essay, file);
	return text === null ? null : (JSON.parse(text) as T);
};

/** The brief that every later step works from. Written twice: before the research, and again
 *  from what it found and what the owner answered. */
async function askForBrief(
	db: Db,
	essay: Essay,
	angle: typeof angles.$inferSelect,
	news: { evidence?: EvidencePage; comments?: string } = {},
): Promise<Assignment> {
	const idea = essay.ideaId
		? db.select().from(ideas).where(eq(ideas.id, essay.ideaId)).get()
		: undefined;
	const talk = db
		.select()
		.from(messages)
		.where(eq(messages.essayId, essay.id))
		.orderBy(asc(messages.id))
		.all();
	return askClaude({
		what: "The brief",
		prompt: "uppdrag.md",
		inputs: {
			idea: idea ? ideaCard(idea) : essay.workingTitle,
			angle: angleText(angle),
			previous_round: db
				.select()
				.from(angles)
				.where(and(eq(angles.essayId, essay.id), ne(angles.id, angle.id)))
				.all()
				.map(angleText)
				.join("\n\n"),
			earlier_essays: essaysInFull(angle.buildsOn.map((b) => b.slug)),
			owner_comments: talk
				.map((m) => `${m.author === "owner" ? "Owner" : "Desk"}: ${m.text}`)
				.join("\n\n"),
			recipe: recipe(angle.type),
			positions: positionsText(db),
			brief_before:
				news.evidence || news.comments ? JSON.stringify(essay.assignment, null, 1) : undefined,
			evidence: news.evidence ? JSON.stringify(news.evidence, null, 1) : undefined,
			comments_on_the_text: news.comments,
		},
		schema: Assignment,
	});
}

const gatherEvidence: Step = async (db, job) => {
	let essay = essayOf(db, job);
	const angle = essay.angleId
		? db.select().from(angles).where(eq(angles.id, essay.angleId)).get()
		: undefined;
	if (!angle) throw new Error("No angle has been chosen.");
	if (
		angle.type === "portratt" &&
		!existsSync(join(dataDir(), "sources", String(essay.id), "interview.md"))
	)
		throw new Error(
			"A portrait needs a conversation. Add the interview to the essay, then try again.",
		);
	if (!essay.assignment) {
		note(db, job.id, "Writing the brief", "From the angle and what you said about it");
		const assignment = await askForBrief(db, essay, angle);
		setEssay(db, essay.id, { assignment, type: assignment.type, workingTitle: assignment.title });
		essay = essayOf(db, job);
	}
	const brief = essay.assignment;
	if (!brief) throw new Error("The brief was not saved.");

	const run = await (await pipeline(db, job, essay, brief)).produce(
		topicOf(essay),
		undefined,
		brief,
		{
			resume: true,
			stopAfter: "factCheck",
		},
	);
	setEssay(db, essay.id, { runDir: run.outputDir });
	const research = run.stages.research?.data ?? readRun<ResearchOutput>(essay, "research.json");
	const factCheck =
		run.stages.factCheck?.data ?? readRun<FactCheckOutput>(essay, "fact-check.json");
	// A fact-check that says no is an answer for the owner. Anything else that failed is not.
	if (!(research && factCheck))
		raise(run.stages.research?.error ?? run.stages.factCheck?.error, "Research");

	note(db, job.id, "Asking the opponent", "Astra argues against the claim");
	const page = await askAstra({
		what: "The opponent's memo",
		prompt: "motpart.md",
		inputs: {
			angle: `${brief.thesis}\n\n${brief.angle}`,
			research: JSON.stringify(research),
			fact_check: JSON.stringify(factCheck),
			positions: positionsText(db),
			earlier_essays: essaysInFull(angle.buildsOn.map((b) => b.slug)),
		},
		schema: EvidencePage,
		effort: "high",
	});
	const evidence: EvidencePage = run.success
		? page
		: {
				...page,
				verdict: page.verdict === "holds" ? "holds-with-changes" : page.verdict,
				weakSpots: [`The fact-check did not pass: ${factCheck.summary}`, ...page.weakSpots],
			};
	setEssay(db, essay.id, { evidence, state: "evidence-ready" });
};

/** The edits are done over from the start; the research and the first draft are kept. */
function startOver(essay: Essay, versionId: number): void {
	const dir = join(runsDir(), runSlug(topicOf(essay)));
	const kept = join(dir, `edit-checkpoint-before-${versionId}.json`);
	// The kept file also says that this was done, when the job resumes after a stop.
	if (existsSync(kept)) return;
	mkdirSync(dir, { recursive: true });
	const now = join(dir, "edit-checkpoint.json");
	if (existsSync(now)) renameSync(now, kept);
	else writeFileSync(kept, "");
}

/**
 * The reviewers read the brief and not the comments. What the owner has turned against would
 * otherwise be put back by the first of them who misses it.
 */
async function briefAgain(db: Db, job: Job, essay: Essay, version: Version): Promise<Assignment> {
	const old = essay.assignment;
	if (!old) throw new Error("The essay has no brief.");
	const angle = essay.angleId
		? db.select().from(angles).where(eq(angles.id, essay.angleId)).get()
		: undefined;
	if (!angle || old.afterReading === version.id) return old;
	note(db, job.id, "Rewriting the brief", "From your comments on the text");
	const comments = commentsOn(db, essay, version).now.map(describeComment).join("\n\n");
	const next = {
		...(await askForBrief(db, essay, angle, { comments })),
		type: essay.type,
		afterEvidence: true,
		afterReading: version.id,
	};
	setEssay(db, essay.id, { assignment: next });
	return next;
}

/** The pipeline from the first draft to the finished text, or once more from `again`. */
async function produce(db: Db, job: Job, essay: Essay, old: Assignment, again?: Version) {
	const brief = again ? await briefAgain(db, job, essay, again) : old;
	if (again) startOver(essay, again.id);
	const run = await (await pipeline(db, job, essay, brief, again)).produce(
		topicOf(essay),
		undefined,
		brief,
		{ resume: true },
	);
	if (!(run.success && run.finalArticle)) {
		const failed = Object.values(run.stages).find((s) => s && !s.success);
		raise(
			failed?.error ?? run.codexRuns?.find((r) => r.status === "failed")?.error,
			"Writing stopped",
		);
	}
	const meta = readRun<{ title: string; description?: string }>(essay, "metadata.json");
	addVersion(
		db,
		essay.id,
		{
			title: meta?.title ?? brief.title,
			description: meta?.description ?? "",
			body: run.finalArticle,
		},
		"pipeline",
	);
}

const writeEssay: Step = async (db, job) => {
	let essay = essayOf(db, job);
	if (!essay.assignment) throw new Error("The essay has no brief.");
	let version = latestVersion(db, essay.id);
	const angle = essay.angleId
		? db.select().from(angles).where(eq(angles.id, essay.angleId)).get()
		: undefined;
	if (!version && angle && essay.evidence && !essay.assignment.afterEvidence) {
		note(db, job.id, "Rewriting the brief", "From the evidence and your answer");
		const settled = await askForBrief(db, essay, angle, { evidence: essay.evidence });
		setEssay(db, essay.id, {
			assignment: { ...settled, type: essay.type, afterEvidence: true },
			workingTitle: settled.title,
		});
		essay = essayOf(db, job);
	}
	const brief = essay.assignment;
	if (!brief) throw new Error("The brief was not saved.");
	if (!version || version.id === job.payload.again) {
		await produce(db, job, essay, brief, version);
		version = latestVersion(db, essay.id);
		// Written from the comments, the essay also has a new brief.
		essay = essayOf(db, job);
	}
	if (!version) throw new Error("The finished essay was not saved.");
	if (version.origin === "pipeline" && essay.questions === null) {
		await lastLook(db, job, essay, version);
		version = latestVersion(db, essay.id) ?? version;
	}
	if (version.origin === "pipeline" || version.origin === "settled") {
		await clearTheWay(db, job, essay, version);
		version = latestVersion(db, essay.id) ?? version;
		note(db, job.id, "Checking your rules", "Each rule against each sentence");
		await applyRules(db, essay, version);
	}
	if (essay.id % 2 === 0 && !essay.openings) await otherOpening(db, job, essay);
	const last = latestVersion(db, essay.id) ?? version;
	note(db, job.id, "Running the checks", "Quran, house style, sources, language");
	runChecks(db, last.id);
	setEssay(db, essay.id, { state: "reading", workingTitle: last.title });
};

const withoutNotes = (body: string) =>
	body
		.replace(/^\[\^[^\]]+\]:.*(?:\n[ \t]+.*)*\n?/gm, "")
		.replace(/\[\^[^\]]+\]/g, "")
		.trim();
const describeReading = (r: ColdReading) =>
	[...r.weak.map((w, i) => `${i + 1}. »${w.quote}«\n   ${w.wrong}`), `Bäst: »${r.best}«`].join(
		"\n",
	);

/** What the owner has said about this version, and about the ones before it. */
function commentsOn(db: Db, essay: Essay, version: Version) {
	const said = db
		.select()
		.from(cases)
		.where(and(eq(cases.essayId, essay.id), ne(cases.status, "withdrawn")))
		.all();
	// A comment made before a hand edit belongs to an earlier version and is still open.
	const isNow = (c: (typeof said)[number]) => c.versionId === version.id || c.status === "open";
	return { now: said.filter(isNow), before: said.filter((c) => !isNow(c)) };
}

const describeComment = (c: typeof cases.$inferSelect) =>
	`[${c.id}] ${c.kind}\nPassage: ${c.quote ? `${c.prefix}⟦${c.quote}⟧${c.suffix}` : "(the whole text)"}\nComment: ${c.comment}`;

/** Two strangers read the text and nothing else. They say where it lost them. */
async function coldReadings(db: Db, job: Job, text: Draft) {
	note(db, job.id, "Two cold readings", "By Claude and Astra, who see only the text");
	const cold = {
		what: "The cold reading",
		prompt: "kall.md",
		inputs: {
			essä: `# ${text.title}\n\n${text.description ?? ""}\n\n${withoutNotes(cleanBody(text.body))}`,
		},
		schema: ColdReading,
		effort: "high" as const,
	};
	const [first, second] = await Promise.all([askAstra(cold), askClaude(cold)]);
	return { first_reader: describeReading(first), second_reader: describeReading(second) };
}

/**
 * The first draft holds the material and rarely the essay. The author reads what two
 * strangers stopped at, and what the owner has said when there is anything, and writes it
 * once more with all the sources at hand.
 */
async function rework(
	db: Db,
	job: Job,
	essay: Essay,
	brief: Assignment,
	first: Draft,
	rules: string,
	again?: Version,
): Promise<Draft> {
	const draft = again ?? first;
	const { now, before } = again ? commentsOn(db, essay, again) : { now: [], before: [] };
	const cold = await coldReadings(db, job, draft);
	note(
		db,
		job.id,
		"Writing it once more",
		again ? "From your comments and two cold readings" : "From what the two readers stopped at",
	);
	const prompts = join(newPrompts, "..");
	const next = await askClaude({
		what: "The rewrite",
		prompt: "omtag.md",
		inputs: {
			comments: now.map(describeComment).join("\n\n"),
			earlier_comments: before.map(describeComment).join("\n\n"),
			...cold,
			title: draft.title,
			description: draft.description,
			essay: cleanBody(draft.body),
			words: String(withoutNotes(draft.body).split(/\s+/).length),
			assignment: JSON.stringify(brief),
			recipe: recipe(brief.type),
			positions: positionsText(db),
			rules,
			research: JSON.stringify(readRun<ResearchOutput>(essay, "research.json") ?? ""),
			fact_check: JSON.stringify(readRun<FactCheckOutput>(essay, "fact-check.json") ?? ""),
			house_rules: readFileSync(join(prompts, "house-rules.md"), "utf8"),
			authors_guide: readFileSync(join(newPrompts, "author.md"), "utf8"),
		},
		schema: Rework,
		effort: "high",
		timeout: 40 * 60_000,
	});
	const body = tidy(next.body);
	const wrong = misfit(body);
	if (wrong) {
		if (again) throw new Error(`The new text could not be used: ${wrong}`);
		note(db, job.id, "The first draft stays", wrong);
		return draft;
	}
	note(db, job.id, "Written once more", next.changed);
	const mine = new Set(now.filter((c) => c.kind !== "good").map((c) => c.id));
	for (const r of next.replies)
		if (mine.delete(r.commentId))
			db.update(cases)
				.set({ reply: r.reply, status: "accepted" })
				.where(eq(cases.id, r.commentId))
				.run();
	// A comment without a reply is still open when the owner reads the new text.
	if (mine.size) note(db, job.id, "Not answered", `${mine.size} of your comments`);
	return { ...next, body };
}

/**
 * What the reviewer could not settle is looked up here, so that the owner meets a finished
 * text and only the questions that are the owner's to answer.
 */
async function lastLook(db: Db, job: Job, essay: Essay, version: Version): Promise<void> {
	const open = readRunText(essay, "open-issues.md");
	const toEditor = readRun<Partial<Rework>>(essay, "rework.json")?.to_editor;
	const cold = await coldReadings(db, job, version);
	note(db, job.id, "Settling what was left open", "Sources are opened again");
	const answer = await askClaude({
		what: "The last look",
		prompt: "sista.md",
		inputs: {
			open_list: [open, toEditor && `Från den som skrev om texten: ${toEditor}`]
				.filter(Boolean)
				.join("\n\n"),
			...cold,
			title: version.title,
			description: version.description,
			essay: version.body,
			assignment: JSON.stringify(essay.assignment),
			positions: positionsText(db),
			rules: rulesFor(db, essay).map(describeRule).join("\n"),
			research: JSON.stringify(readRun<ResearchOutput>(essay, "research.json") ?? ""),
			fact_check: JSON.stringify(readRun<FactCheckOutput>(essay, "fact-check.json") ?? ""),
		},
		schema: LastLook,
		tools: RESEARCH_ALLOWED_TOOLS,
		effort: "high",
		timeout: 40 * 60_000,
	});
	db.transaction(() => {
		const body = settle(db, essay, version, answer.patches);
		setEssay(db, essay.id, {
			questions: answer.questions.map((q, i) => {
				const quote = plainText(q.quote).text;
				const there = quote && locate(body, { quote, prefix: "", suffix: "" });
				return { ...q, quote: there ? quote : "", id: i + 1, answer: null };
			}),
		});
	});
}

/**
 * A check that stops the publishing is put right before the owner reads. Otherwise the owner
 * would approve a text and learn afterwards that it cannot go out.
 */
async function clearTheWay(db: Db, job: Job, essay: Essay, version: Version): Promise<void> {
	const stopped = runChecks(db, version.id).filter((c) => c.blocking && !c.ok);
	if (stopped.length === 0) return;
	note(db, job.id, "Putting right what stops it", stopped.map((c) => c.name).join(", "));
	const answer = await askClaude({
		what: "Putting right what stops it",
		prompt: "hinder.md",
		inputs: {
			stopped: stopped.map((c) => `${c.name}:\n${c.detail}`).join("\n\n"),
			essay: version.body,
			research: JSON.stringify(readRun<ResearchOutput>(essay, "research.json") ?? ""),
			fact_check: JSON.stringify(readRun<FactCheckOutput>(essay, "fact-check.json") ?? ""),
		},
		schema: Mended,
		tools: RESEARCH_ALLOWED_TOOLS,
		timeout: 20 * 60_000,
	});
	settle(db, essay, version, answer.patches);
}

/** Changes the desk makes on its own: kept beside the text, and refused where a guard says so. */
function settle(db: Db, essay: Essay, version: Version, wanted: Mended["patches"]): string {
	const done = applyTextPatches(version.body, wanted, {
		protectHeadings: false,
		sourceEdits: true,
		vet: unknownWord,
	});
	db.transaction(() => {
		for (const patch of wanted) {
			const refused = done.rejected.find((r) => r.patch === patch);
			db.insert(patches)
				.values({
					essayId: essay.id,
					versionId: version.id,
					...patch,
					status: refused ? "blocked" : "accepted",
					blockedFor: refused?.reason ?? "",
				})
				.run();
		}
		if (done.applied.length > 0)
			addVersion(
				db,
				essay.id,
				{ title: version.title, description: version.description, body: done.body },
				"settled",
			);
	});
	return done.body;
}

/**
 * Every other essay comes with a second opening, written by Astra. It is offered only when it
 * fits and its facts hold, and an essay never waits or fails for want of one.
 */
async function otherOpening(db: Db, job: Job, essay: Essay): Promise<void> {
	const version = latestVersion(db, essay.id);
	const parts = version && splitOpening(version.body);
	if (!parts) return;
	const none = (why: string) => note(db, job.id, "No second opening this time", why);
	const sources = {
		research: JSON.stringify(readRun<ResearchOutput>(essay, "research.json") ?? ""),
		fact_check: JSON.stringify(readRun<FactCheckOutput>(essay, "fact-check.json") ?? ""),
	};
	try {
		note(db, job.id, "Writing a second opening", "You choose between two, unlabelled");
		const { opening, notes, way_in } = await askAstra({
			what: "The second opening",
			prompt: "oppning.md",
			inputs: {
				opening: parts.opening,
				essay: version.body,
				...sources,
				recipe: recipe(essay.type),
				rules: rulesFor(db, essay).map(describeRule).join("\n"),
				opening_choices: choicesText(db, "opening", 8),
			},
			schema: OtherOpening,
			effort: "high",
		});
		const other = cleanBody(opening);
		if (!other) return none("The material held no other way in");
		const wrong =
			unfit(other, withOpening(other, parts.rest, notes)) ||
			unknownWord({ original: parts.opening, replacement: other, reason: "" });
		if (wrong) return none(wrong);
		const checked = await askClaude({
			what: "The check of the second opening",
			prompt: "andrat.md",
			inputs: {
				changes: `[1]\nBefore: ${parts.opening}\nNow: ${other}\nWhy: another opening, which starts in ${way_in}`,
				essay: withOpening(other, parts.rest, notes),
				...sources,
			},
			schema: ChangedClaims,
			tools: RESEARCH_ALLOWED_TOOLS,
			timeout: 20 * 60_000,
		});
		const doubt = checked.verdicts.find((v) => v.verdict !== "holds");
		if (doubt) return none(doubt.note);
		setEssay(db, essay.id, {
			openings: {
				versionId: version.id,
				desk: parts.opening,
				other,
				notes,
				first: Math.random() < 0.5 ? "desk" : "other",
				picked: null,
			},
		});
	} catch (error) {
		none(error instanceof Error ? error.message.slice(0, 300) : String(error));
	}
}

/** The pass before the owner reads: every active rule against the text, hits fixed. */
async function applyRules(db: Db, essay: Essay, version: Version): Promise<void> {
	const active = rulesFor(db, essay);
	if (active.length === 0) return;
	const hits = codeHits(version.body, active);
	const checked = active.filter((r) => r.check !== "guidance");
	if (checked.length === 0) return;
	const answer = await askClaude({
		what: "Checking the rules",
		prompt: "regelkontroll.md",
		inputs: {
			rules: checked.map(describeRule).join("\n"),
			cases: checked
				.flatMap((r) =>
					sourcesOf(db, r.id)
						.slice(0, 2)
						.map((c) => `Rule ${r.id}: ${describeCase(c).slice(2)}`),
				)
				.join("\n"),
			code_hits: hits.map((h) => `[${h.rule.id}] »${h.words}« in: ${h.sentence}`).join("\n"),
			essay: version.body,
		},
		schema: RuleCheck,
	});
	const known = new Set(checked.map((r) => r.id));
	const wanted = answer.hits.filter((h) => known.has(h.ruleId));
	const done = applyTextPatches(version.body, wanted, { protectHeadings: false, vet: unknownWord });
	db.transaction(() => {
		for (const hit of wanted) {
			const refused = done.rejected.find((r) => r.patch === hit);
			db.insert(patches)
				.values({
					essayId: essay.id,
					versionId: version.id,
					ruleId: hit.ruleId,
					original: hit.original,
					replacement: hit.replacement,
					reason: hit.reason,
					status: refused ? "blocked" : "accepted",
					blockedFor: refused?.reason ?? "",
				})
				.run();
			const rule = db.select().from(rules).where(eq(rules.id, hit.ruleId)).get();
			if (rule)
				db.update(rules)
					.set({ hits: rule.hits + 1 })
					.where(eq(rules.id, rule.id))
					.run();
		}
		if (done.applied.length > 0)
			addVersion(
				db,
				essay.id,
				{ title: version.title, description: version.description, body: done.body },
				"rules",
			);
	});
}

let house: Set<string> | undefined;
const unknownWord = (patch: TextPatch) => {
	const found = newMisspellings(swedishPart(patch.original), swedishPart(patch.replacement));
	if (!found?.length) return undefined;
	house ??= houseWords(
		["articles", "svar", "fordjupning"].flatMap((folder) =>
			readPublishedEssays(join(publicRepo(), "data", folder)).map((e) => e.text),
		),
	);
	const bad = stillUnknown(found, house, (word) => newMisspellings("", word)?.length !== 0);
	return bad.length ? `unknown word: ${bad.join(", ")}` : undefined;
};

// ─── Revision ────────────────────────────────────────────────────────────────

const reviseEssay: Step = async (db, job) => {
	const essay = essayOf(db, job);
	const version = latestVersion(db, essay.id);
	if (!version) throw new Error("There is no text to revise.");
	const open = db
		.select()
		.from(cases)
		.where(and(eq(cases.essayId, essay.id), eq(cases.status, "open"), ne(cases.kind, "good")))
		.all();
	if (open.length === 0) {
		setEssay(db, essay.id, { state: "reading" });
		return;
	}
	note(
		db,
		job.id,
		"Answering your comments",
		open.length === 1 ? "One comment" : `${open.length} comments`,
	);
	const liked = db
		.select()
		.from(cases)
		.where(and(eq(cases.essayId, essay.id), eq(cases.kind, "good"), ne(cases.status, "withdrawn")))
		.all()
		.filter((c) => c.source === "comment" && c.quote && locate(version.body, c));
	const near = similarCases(db, await probesFor(open.map((c) => `${c.quote} ${c.comment}`)), {
		kinds: ["swedish", "structure", "fact", "position"],
		notEssay: essay.id,
	});
	const answer = await askClaude({
		what: "The revision",
		prompt: "revidera.md",
		inputs: {
			essay: version.body,
			title: version.title,
			description: version.description,
			comments: [...open, ...liked].map(describeComment).join("\n\n"),
			rules: rulesFor(db, essay).map(describeRule).join("\n"),
			cases: near.map(describeCase).join("\n"),
			positions: positionsText(db),
			research: JSON.stringify(readRun<ResearchOutput>(essay, "research.json") ?? ""),
			fact_check: JSON.stringify(readRun<FactCheckOutput>(essay, "fact-check.json") ?? ""),
			recipe: recipe(essay.type),
		},
		schema: Revision,
		tools: RESEARCH_ALLOWED_TOOLS,
		effort: "xhigh",
		timeout: 40 * 60_000,
	});

	const byId = new Map(open.map((c) => [c.id, c]));
	db.transaction(() => {
		db.delete(patches)
			.where(and(eq(patches.essayId, essay.id), eq(patches.status, "proposed")))
			.run();
		for (const p of answer.patches) {
			const owner = p.commentId === null ? undefined : byId.get(p.commentId);
			// The guards protect quotations, notes and figures. A comment on what the text says may
			// touch them, or a passage with a note could never be cut. One on the Swedish may not.
			const trial = applyTextPatches(version.body, [p], {
				protectHeadings: false,
				sourceEdits: owner !== undefined && owner.kind !== "swedish",
				vet: unknownWord,
			});
			// A patch outside the paragraph the comment stands in is a change nobody asked for
			// there, so it is shown as a sister fault instead of as the answer.
			const spot = owner && locate(version.body, owner);
			const block = spot && enclosingBlocks(version.body, spot);
			const at = version.body.indexOf(p.original);
			const inside = !block || (at >= block.start && at < block.end);
			db.insert(patches)
				.values({
					essayId: essay.id,
					versionId: version.id,
					caseId: inside ? (owner?.id ?? null) : null,
					original: p.original,
					replacement: p.replacement,
					reason: p.reason,
					meaningChanged: p.meaningChanged,
					status: trial.applied.length ? "proposed" : "blocked",
					blockedFor: trial.rejected[0]?.reason ?? "",
				})
				.run();
		}
		for (const r of answer.replies)
			if (byId.has(r.commentId))
				db.update(cases)
					.set({ reply: r.reply, status: "answered" })
					.where(eq(cases.id, r.commentId))
					.run();
	});
	setEssay(db, essay.id, { state: "revising" });
};

const checkVersion: Step = async (db, job) => {
	const essay = essayOf(db, job);
	const version = latestVersion(db, essay.id);
	if (!version) return;
	runChecks(db, version.id);
	const changed = db
		.select()
		.from(patches)
		.where(
			and(
				eq(patches.essayId, essay.id),
				eq(patches.status, "accepted"),
				eq(patches.meaningChanged, true),
				eq(patches.checked, ""),
			),
		)
		.all();
	if (changed.length === 0) return;
	note(db, job.id, "Checking what now says something else", "Against the sources");
	const answer = await askClaude({
		what: "The check of changed claims",
		prompt: "andrat.md",
		inputs: {
			changes: changed
				.map(
					(p) =>
						`[${p.id}]\nBefore: ${p.original}\nNow: ${p.replacement || "(taken out)"}\nWhy: ${p.reason}`,
				)
				.join("\n\n"),
			essay: version.body,
			research: JSON.stringify(readRun<ResearchOutput>(essay, "research.json") ?? ""),
			fact_check: JSON.stringify(readRun<FactCheckOutput>(essay, "fact-check.json") ?? ""),
		},
		schema: ChangedClaims,
		tools: RESEARCH_ALLOWED_TOOLS,
		timeout: 20 * 60_000,
	});
	const byId = new Map(changed.map((p) => [p.id, p]));
	const questions = [...(essayOf(db, job).questions ?? [])];
	db.transaction(() => {
		for (const v of answer.verdicts) {
			const patch = byId.get(v.id);
			if (!patch) continue;
			const doubt = v.verdict === "holds" ? "" : v.note || v.verdict;
			db.update(patches)
				.set({ checked: doubt || "holds" })
				.where(eq(patches.id, v.id))
				.run();
			if (!doubt) continue;
			const quote = plainText(patch.replacement).text;
			const there = quote && locate(version.body, { quote, prefix: "", suffix: "" });
			questions.push({
				id: Math.max(0, ...questions.map((q) => q.id)) + 1,
				question: doubt,
				suggestion: v.change || "Go back to the earlier wording.",
				kind: "fact",
				quote: there ? quote : "",
				answer: null,
			});
		}
		setEssay(db, essay.id, { questions });
	});
	runChecks(db, version.id);
};

// ─── Covers ──────────────────────────────────────────────────────────────────

const coverContext = (db: Db, essay: Essay) => {
	const v = latestVersion(db, essay.id);
	return {
		essay: `${v?.title ?? essay.workingTitle}\n${v?.description ?? ""}\n\n${v?.body ?? ""}`,
		neighbours: coverNeighbours(),
	};
};

/** Draw every picture that is planned and not made. One that fails doesn't stop the other. */
async function drawPending(db: Db, job: Job, essay: Essay): Promise<void> {
	const pending = db
		.select()
		.from(covers)
		.where(and(eq(covers.essayId, essay.id), isNull(covers.file), eq(covers.status, "making")))
		.all();
	const context = coverContext(db, essay);
	for (const c of pending) {
		note(db, job.id, "Making the cover", c.idea);
		try {
			await makeCover(db, c.id, context);
		} catch (error) {
			if (error instanceof UsageLimit) throw error;
			db.update(covers)
				.set({
					status: "failed",
					error: error instanceof Error ? error.message.slice(0, 500) : String(error),
				})
				.where(eq(covers.id, c.id))
				.run();
		}
	}
}

const planCovers: Step = async (db, job) => {
	const essay = essayOf(db, job);
	const waiting = db
		.select()
		.from(covers)
		.where(and(eq(covers.essayId, essay.id), eq(covers.status, "making")))
		.all();
	if (waiting.length === 0) {
		note(db, job.id, "Planning the cover", "Two scenes");
		const plan = await askClaude({
			what: "The cover plan",
			prompt: "omslag.md",
			inputs: {
				essay: coverContext(db, essay).essay,
				neighbour_covers: coverContext(db, essay).neighbours,
				past_choices: choicesText(db, "cover"),
				owner_comments: db
					.select()
					.from(choices)
					.where(and(eq(choices.kind, "cover"), eq(choices.essayId, essay.id)))
					.all()
					.map((c) => `- Turned down: ${c.option}${c.reason ? `\n  The owner: ${c.reason}` : ""}`)
					.join("\n"),
			},
			schema: CoverPlan,
		});
		for (const s of plan.scenes)
			db.insert(covers)
				.values({ essayId: essay.id, ...s })
				.run();
	}
	await drawPending(db, job, essay);
};

/** What the latest covers show, from their alt texts: a new one should not look like them. */
function coverNeighbours(): string {
	const all = essayIndex()
		.split("\n")
		.slice(0, 12)
		.flatMap((line) => /^- (\S+) /.exec(line)?.[1] ?? []);
	return all
		.flatMap((slug) => {
			const path = join(articlesDir(), `${slug}.md`);
			const alt = existsSync(path) && /^imageAlt:\s*"(.*)"$/m.exec(readFileSync(path, "utf8"))?.[1];
			return alt ? [`- ${slug}: ${alt}`] : [];
		})
		.join("\n");
}

const editCover: Step = async (db, job) => drawPending(db, job, essayOf(db, job));

// ─── Lessons ─────────────────────────────────────────────────────────────────

const embedCases: Step = async (db, job) => {
	const bare = db.select().from(cases).where(isNull(cases.embedding)).all();
	note(db, job.id, "Indexing your comments", `${bare.length} new`);
	for (const c of bare) {
		const v = await generateLocalEmbedding(
			`${c.before || c.quote} ${c.comment}`.slice(0, 1500),
			"passage",
		);
		db.update(cases)
			.set({ embedding: toBlob(v) })
			.where(eq(cases.id, c.id))
			.run();
	}
};

const learn: Step = async (db, job) => {
	const essay = essayOf(db, job);
	await embedCases(db, job);
	const own = db
		.select()
		.from(cases)
		.where(
			and(eq(cases.essayId, essay.id), isNull(cases.repeatsRuleId), ne(cases.status, "withdrawn")),
		)
		.all();
	const filed = new Set(
		db
			.select({ e: rules.essayId })
			.from(rules)
			.where(eq(rules.essayId, essay.id))
			.all()
			.map((r) => r.e),
	);
	if (own.length === 0 || filed.size > 0) return;
	note(db, job.id, "Drawing the lessons", `${own.length} comments`);
	const live = db
		.select()
		.from(rules)
		.where(inArray(rules.status, ["active", "waiting"]))
		.all();
	const proposal = await askClaude({
		what: "The lessons",
		prompt: "regel.md",
		inputs: {
			comments: own
				.map(
					(c) =>
						`[${c.id}] ${c.kind}\nPassage: ${c.prefix}⟦${c.quote}⟧${c.suffix}\nComment: ${c.comment || "(none)"}${c.after ? `\nBecame: ${c.after}` : ""}`,
				)
				.join("\n\n"),
			rules: live.map((r) => `[${r.id}] (${r.kind}, ${r.scope}, ${r.status}) ${r.rule}`).join("\n"),
			positions: positionsText(db),
			essay: latestVersion(db, essay.id)?.body,
		},
		schema: LessonProposal,
	});
	fileProposals(db, essay, proposal);
};

const versionBody = (db: Db, id: number | null) =>
	id === null ? undefined : db.select().from(versions).where(eq(versions.id, id)).get()?.body;

/**
 * Try a rule that only a model can check on what has already been said. A rule that misses
 * its own source, or strikes at a passage marked good, goes back to the owner.
 */
const replayRule: Step = async (db, job) => {
	const rule = db
		.select()
		.from(rules)
		.where(eq(rules.id, Number(job.payload.ruleId)))
		.get();
	if (rule?.status !== "active") return;
	const sources = sourcesOf(db, rule.id);
	const good = goodCases(db).slice(-30);
	note(db, job.id, "Trying the rule on earlier comments", rule.rule);
	const text = (c: (typeof sources)[number]) => c.before || `${c.prefix}${c.quote}${c.suffix}`;
	const answer = await askClaude({
		what: "The replay",
		prompt: "regelkontroll.md",
		inputs: {
			rules: describeRule(rule),
			// A rule may be about the essay as a whole ("at most once"), so where the text the
			// owner commented on is kept, the rule is tried on all of it.
			essay: [
				...new Set([
					...sources.map((c) => versionBody(db, c.versionId) ?? text(c)),
					...good.map(text),
				]),
			].join("\n\n"),
		},
		schema: RuleCheck,
		effort: "medium",
	});
	const struck = (c: (typeof sources)[number]) =>
		answer.hits.some((h) => text(c).includes(h.original) || h.original.includes(c.quote));
	const replay = {
		caught: sources.filter(struck).map((c) => c.id),
		missed: sources.filter((c) => !struck(c)).map((c) => c.id),
		falseAlarms: good.filter(struck).map((c) => c.id),
	};
	db.update(rules)
		.set({ replay, status: isClean(replay) ? "active" : "proposed" })
		.where(eq(rules.id, rule.id))
		.run();
};

export const STEPS: Record<Job["kind"], Step> = {
	ideas: proposeIdeas,
	angles: proposeAngles,
	evidence: gatherEvidence,
	write: writeEssay,
	revise: reviseEssay,
	checks: checkVersion,
	cover: planCovers,
	"cover-edit": editCover,
	lessons: learn,
	embed: embedCases,
	replay: replayRule,
};

/** What the desk prepares on its own: a full board, and angles for the two best ideas. */
export function prepareAhead(db: Db, now = Date.now()): void {
	const board = db.select().from(ideas).where(eq(ideas.status, "board")).all();
	const newest = db.select().from(ideas).orderBy(desc(ideas.id)).limit(1).get();
	const age = newest ? now - Date.parse(newest.createdAt) : Number.POSITIVE_INFINITY;
	if ((board.length < 3 && age > 12 * 3_600_000) || age > 7 * 86_400_000)
		enqueue(db, "ideas", { priority: PRIORITY.ahead });

	const started = new Set(
		db
			.select({ id: essays.ideaId })
			.from(essays)
			.all()
			.map((e) => e.id),
	);
	const prepared = db.select().from(essays).where(eq(essays.state, "prepared")).all();
	const waiting = prepared.filter((e) => board.some((i) => i.id === e.ideaId)).length;
	for (const idea of ranked(board)
		.filter((i) => !started.has(i.id))
		.slice(0, Math.max(0, 2 - waiting))) {
		const essay = db
			.insert(essays)
			.values({ ideaId: idea.id, workingTitle: idea.title, type: idea.type, state: "prepared" })
			.returning()
			.get();
		enqueue(db, "angles", { essayId: essay.id, priority: PRIORITY.ahead });
	}
}
