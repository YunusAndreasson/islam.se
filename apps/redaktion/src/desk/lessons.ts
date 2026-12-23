import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { cases, essays, positions, ruleCases, rules } from "../db/schema.ts";
import type { EssayType, LessonProposal } from "./contracts.ts";
import { stamp } from "./queue.ts";

/**
 * What the desk has learned, and who gets to read which part of it.
 *
 * Cases are what the owner said. Rules are what we agreed it means. Code moves both: a
 * model may propose a rule, but no model rewrites the list, because each rewrite of a whole
 * memory loses some of it.
 */

export type Rule = typeof rules.$inferSelect;
export type Case = typeof cases.$inferSelect;

/** How many earlier cases a stage reads. More than this and they stop being read. */
const CASES_PER_STAGE = 8;
/** What the owner wrote beats an old correction that is just as close. */
const OWN_WORDS = 0.03;
/** Below this the nearest case is about something else (multilingual-e5-small, normalised). */
const MIN_SIMILARITY = 0.8;

/** A rule's pattern, or null when it doesn't compile: a broken pattern must not stop a run. */
export function compile(rule: Pick<Rule, "check" | "pattern">): RegExp | null {
	if (rule.check !== "code" || !rule.pattern) return null;
	try {
		return new RegExp(rule.pattern, "giu");
	} catch {
		return null;
	}
}

/** The rules that bind an essay: general ones, its own type's, and those made for it alone. */
export function rulesFor(db: Db, essay: { id?: number; type: EssayType }): Rule[] {
	return db
		.select()
		.from(rules)
		.where(eq(rules.status, "active"))
		.orderBy(rules.id)
		.all()
		.filter(
			(r) =>
				r.scope === "always" ||
				(r.scope === "type" && r.essayType === essay.type) ||
				(r.scope === "here" && essay.id !== undefined && r.essayId === essay.id),
		);
}

export interface CodeHit {
	rule: Rule;
	/** The sentence the words stand in. */
	sentence: string;
	words: string;
}

/** Every place a coded rule matches in the essay's own prose. Quotations are left alone. */
export function codeHits(body: string, active: Rule[]): CodeHit[] {
	const prose = body
		.replace(/```[\s\S]*?```/g, " ")
		.split("\n")
		.filter((line) => !/^\s*(>|\[\^)/.test(line))
		.join("\n");
	const hits: CodeHit[] = [];
	for (const rule of active) {
		const re = compile(rule);
		if (!re) continue;
		for (const m of prose.matchAll(re)) {
			if (!m[0]) continue;
			const at = m.index;
			// Inside »"…"« the words are somebody else's.
			const line = prose.slice(prose.lastIndexOf("\n", at) + 1, at);
			if (((line.match(/["“”]/g) ?? []).length & 1) === 1) continue;
			const from = Math.max(
				prose.lastIndexOf(". ", at) + 2,
				prose.lastIndexOf("\n", at) + 1,
				prose.lastIndexOf("? ", at) + 2,
			);
			const stop = /[.!?](?=\s|$)/.exec(prose.slice(at));
			const to = stop ? at + stop.index + 1 : prose.length;
			hits.push({ rule, words: m[0], sentence: prose.slice(from === 1 ? 0 : from, to).trim() });
		}
	}
	return hits;
}

export interface Replay {
	caught: number[];
	missed: number[];
	falseAlarms: number[];
}

/**
 * Try a coded rule on what has already been said: it must match the passages it came from
 * and spare every passage the owner marked as good.
 */
export function replayCode(
	pattern: string,
	sources: Array<Pick<Case, "id" | "quote" | "prefix" | "suffix" | "before">>,
	good: Array<Pick<Case, "id" | "quote">>,
): Replay | null {
	const re = compile({ check: "code", pattern });
	if (!re) return null;
	const hits = (text: string) => {
		re.lastIndex = 0;
		return re.test(text);
	};
	const caught = sources.filter((c) => hits(`${c.prefix}${c.quote}${c.suffix}`) || hits(c.before));
	return {
		caught: caught.map((c) => c.id),
		missed: sources.filter((c) => !caught.includes(c)).map((c) => c.id),
		falseAlarms: good.filter((c) => hits(c.quote)).map((c) => c.id),
	};
}

export const isClean = (replay: Replay) =>
	replay.missed.length === 0 && replay.falseAlarms.length === 0;

export function sourcesOf(db: Db, ruleId: number): Case[] {
	const ids = db
		.select({ id: ruleCases.caseId })
		.from(ruleCases)
		.where(eq(ruleCases.ruleId, ruleId))
		.all()
		.map((r) => r.id);
	return ids.length ? db.select().from(cases).where(inArray(cases.id, ids)).all() : [];
}

export const goodCases = (db: Db): Case[] =>
	db
		.select()
		.from(cases)
		.where(and(eq(cases.kind, "good"), ne(cases.status, "withdrawn")))
		.all();

const link = (db: Db, ruleId: number, caseIds: number[]) => {
	for (const caseId of caseIds) {
		db.insert(ruleCases).values({ ruleId, caseId }).onConflictDoNothing().run();
	}
};

/**
 * File what a model made of a round of comments. A proposal that repeats a stored rule adds
 * its cases to that rule and changes nothing else; when the rule was already in force, the
 * comment counts as something the owner had to say twice.
 */
export function fileProposals(
	db: Db,
	essay: { id: number; type: EssayType },
	proposal: LessonProposal,
): { proposed: number[]; repeated: number[] } {
	const known = new Set(
		db
			.select({ id: cases.id })
			.from(cases)
			.where(eq(cases.essayId, essay.id))
			.all()
			.map((c) => c.id),
	);
	const proposed: number[] = [];
	const repeated: number[] = [];
	return db.transaction(() => {
		for (const p of proposal.rules) {
			const caseIds = p.caseIds.filter((id) => known.has(id));
			if (caseIds.length === 0) continue; // a rule needs something the owner said
			const old = p.mergesInto
				? db.select().from(rules).where(eq(rules.id, p.mergesInto)).get()
				: undefined;
			if (old && old.status !== "refused" && old.status !== "retired") {
				const before = sourcesOf(db, old.id);
				link(db, old.id, caseIds);
				if (old.status === "active") {
					repeated.push(old.id);
					db.update(cases).set({ repeatsRuleId: old.id }).where(inArray(cases.id, caseIds)).run();
				} else if (old.status === "waiting" && before.some((c) => c.essayId !== essay.id)) {
					// Confirmed once, and now seen in a second essay.
					db.update(rules)
						.set({ status: "active", decidedAt: stamp() })
						.where(eq(rules.id, old.id))
						.run();
				}
				continue;
			}
			const row = db
				.insert(rules)
				.values({
					rule: p.rule,
					exceptions: p.exceptions,
					why: p.why,
					kind: p.kind,
					scope: p.scope,
					essayType: essay.type,
					check:
						p.check === "code" && !compile({ check: "code", pattern: p.pattern })
							? "model"
							: p.check,
					pattern: p.check === "code" ? p.pattern : "",
					status: "proposed",
					essayId: essay.id,
				})
				.returning()
				.get();
			link(db, row.id, caseIds);
			proposed.push(row.id);
		}
		for (const p of proposal.positions) {
			if (!p.caseIds.some((id) => known.has(id))) continue;
			db.insert(positions)
				.values({
					topic: p.topic,
					position: p.position,
					reason: p.reason,
					status: "proposed",
					essayId: essay.id,
				})
				.run();
		}
		return { proposed, repeated };
	});
}

/**
 * The owner's answer to a proposed rule. »Always« and »here« count at once; »this type«
 * waits until a second essay shows the same fault. A coded rule that misses its own source
 * or hits a passage marked good stays proposed with the conflict on show, until the owner
 * says to use it anyway.
 */
export function decideRule(
	db: Db,
	id: number,
	answer: { scope: "here" | "type" | "always" | "refuse"; rule?: string; anyway?: boolean },
): Rule {
	const row = db.select().from(rules).where(eq(rules.id, id)).get();
	if (!row) throw new Error(`There is no rule ${id}.`);
	const set = (values: Partial<typeof rules.$inferInsert>) =>
		db
			.update(rules)
			.set({ ...values, decidedAt: stamp() })
			.where(eq(rules.id, id))
			.returning()
			.get();
	if (answer.scope === "refuse") return set({ status: "refused" });

	const sources = sourcesOf(db, id);
	const replay = row.check === "code" ? replayCode(row.pattern, sources, goodCases(db)) : null;
	const rule = answer.rule?.trim() || row.rule;
	if (replay && !isClean(replay) && !answer.anyway) {
		return db
			.update(rules)
			.set({ replay, rule, scope: answer.scope })
			.where(eq(rules.id, id))
			.returning()
			.get();
	}
	const essaysSeen = new Set(sources.map((c) => c.essayId ?? c.slug));
	const waits = answer.scope === "type" && essaysSeen.size < 2;
	return set({ rule, scope: answer.scope, replay, status: waits ? "waiting" : "active" });
}

export function cosine(a: Float32Array, b: Float32Array): number {
	let dot = 0;
	let na = 0;
	let nb = 0;
	for (let i = 0; i < Math.min(a.length, b.length); i++) {
		const x = a[i] ?? 0;
		const y = b[i] ?? 0;
		dot += x * y;
		na += x * x;
		nb += y * y;
	}
	return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export const toBlob = (v: Float32Array): Buffer =>
	Buffer.from(v.buffer, v.byteOffset, v.byteLength);
export const fromBlob = (b: Buffer): Float32Array =>
	new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);

/** The stored cases closest to any part of a text, most similar first, one per wording. */
export function similarCases(
	db: Db,
	probes: Float32Array[],
	options: { kinds: Case["kind"][]; notEssay?: number; max?: number },
): Case[] {
	const rows = db
		.select()
		.from(cases)
		.where(
			and(
				ne(cases.status, "withdrawn"),
				inArray(cases.kind, options.kinds),
				options.notEssay === undefined ? undefined : ne(cases.essayId, options.notEssay),
			),
		)
		.all();
	// `ne` drops rows without an essay, and the imported cases have none.
	const imported =
		options.notEssay === undefined
			? []
			: db
					.select()
					.from(cases)
					.where(inArray(cases.kind, options.kinds))
					.all()
					.filter((c) => c.essayId === null);
	const seen = new Set<string>();
	return [...rows, ...imported]
		.flatMap((c) => {
			if (!c.embedding) return [];
			const v = fromBlob(c.embedding);
			const score = Math.max(...probes.map((p) => cosine(p, v)));
			return score >= MIN_SIMILARITY
				? [{ c, score: score + (c.source === "import" && !c.comment ? 0 : OWN_WORDS) }]
				: [];
		})
		.sort((a, b) => b.score - a.score)
		.filter(({ c }) => {
			const key = `${c.before || c.quote}→${c.after}`;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		})
		.slice(0, options.max ?? CASES_PER_STAGE)
		.map(({ c }) => c);
}

export const describeRule = (r: Rule) =>
	`- [${r.id}] ${r.rule}${r.exceptions ? ` Undantag: ${r.exceptions}` : ""}${r.why ? ` Skäl: ${r.why}` : ""}`;

export function describeCase(c: Case): string {
	const change = c.before && c.after ? `»${c.before}« → »${c.after}«` : `»${c.quote}«`;
	return `- ${change}${c.comment ? `\n  Redaktören: ${c.comment}` : ""}`;
}

/** The blocks the pipeline hands to its stages (OrchestratorOptions.lessons). */
export function lessonBlocks(
	db: Db,
	essay: { id?: number; type: EssayType },
	probes: Float32Array[],
): { positions: string; writing: string; language: string } {
	const active = rulesFor(db, essay);
	const settled = db
		.select()
		.from(positions)
		.where(eq(positions.status, "active"))
		.orderBy(positions.id)
		.all();
	const block = (tag: string, intro: string, kinds: Case["kind"][]) => {
		const own = active.filter((r) => kinds.includes(r.kind));
		const near = similarCases(db, probes, { kinds, notEssay: essay.id });
		if (own.length === 0 && near.length === 0) return "";
		const parts = [intro];
		if (own.length) parts.push(`Regler:\n${own.map(describeRule).join("\n")}`);
		const told = near.filter((c) => c.comment || c.source !== "import");
		const reworked = near.filter((c) => !told.includes(c));
		if (told.length)
			parts.push(
				`Redaktörens egna fall som liknar det här ämnet eller den här texten:\n${told.map(describeCase).join("\n")}`,
			);
		if (reworked.length)
			parts.push(
				`Så ändrades liknande ställen när äldre texter arbetades om:\n${reworked.map(describeCase).join("\n")}`,
			);
		return `<${tag}>\n${parts.join("\n\n")}\n</${tag}>`;
	};
	return {
		positions: settled.length
			? `<positions>\nDet här har redaktören redan tagit ställning till. Texten säger inte emot det och öppnar inte frågan på nytt.\n\n${settled.map((p) => `- ${p.topic}: ${p.position} (${p.reason})`).join("\n")}\n</positions>`
			: "",
		writing: block(
			"editor_lessons",
			"Det här har redaktören sagt om hur tidigare essäer var byggda. Reglerna gäller. Fallen visar vad de betyder i praktiken; följ tanken, inte orden.",
			["structure", "fact"],
		),
		language: block(
			"editor_edits",
			"Det här har redaktören rättat i språket i tidigare essäer. Reglerna gäller. Fallen är exempel på en sorts svenska som rättas: leta efter andra ställen av samma slag, och kopiera inte ersättningarna, eftersom varje mening rättas efter sitt eget sammanhang. Ändra aldrig vad texten påstår.",
			["swedish"],
		),
	};
}

export interface RepeatRate {
	essayId: number;
	title: string;
	comments: number;
	repeats: number;
	good: number;
}

/** Per essay: how many comments repeated a rule already in force. The desk's one score. */
export function repeatRate(db: Db): RepeatRate[] {
	return db
		.select()
		.from(essays)
		.orderBy(desc(essays.id))
		.all()
		.map((e) => {
			const own = db
				.select()
				.from(cases)
				.where(and(eq(cases.essayId, e.id), ne(cases.status, "withdrawn")))
				.all();
			const faults = own.filter((c) => c.kind !== "good");
			return {
				essayId: e.id,
				title: e.workingTitle,
				comments: faults.length,
				repeats: faults.filter((c) => c.repeatsRuleId !== null).length,
				good: own.length - faults.length,
			};
		})
		.filter((r) => r.comments + r.good > 0);
}
