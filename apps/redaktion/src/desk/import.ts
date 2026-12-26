import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { cases, positions, ruleCases, rules } from "../db/schema.ts";
import { CommentKind, EssayType } from "./contracts.ts";
import { compile } from "./lessons.ts";

/**
 * What was learned before the desk existed: the harvested edits, the corrections in the git
 * history, and the verdicts kept in memory files. The file is private and lives outside the
 * repository. Rules and positions arrive as proposals, so none is in force until the owner
 * has read it.
 */
export const ImportFile = z.object({
	cases: z.array(
		z.object({
			ref: z.string().default(""),
			source: z.enum(["harvest", "import"]),
			slug: z.string(),
			essayType: EssayType.optional(),
			kind: CommentKind,
			quote: z.string().default(""),
			before: z.string().default(""),
			after: z.string().default(""),
			/** The owner's own words, or nothing. Never a paraphrase. */
			comment: z.string().default(""),
			at: z.string().optional(),
		}),
	),
	rules: z.array(
		z.object({
			rule: z.string().min(1),
			exceptions: z.string().default(""),
			why: z.string().default(""),
			kind: CommentKind,
			check: z.enum(["code", "model", "guidance"]),
			pattern: z.string().default(""),
			cases: z.array(z.string()).default([]),
		}),
	),
	positions: z.array(
		z.object({ topic: z.string().min(1), position: z.string().min(1), reason: z.string() }),
	),
});
export type ImportFile = z.input<typeof ImportFile>;

/** Reading the same file twice adds nothing the second time. */
export function importLessons(
	db: Db,
	input: ImportFile,
): { cases: number; rules: number; positions: number } {
	const file = ImportFile.parse(input);
	for (const r of file.rules)
		if (r.check === "code" && !compile(r))
			throw new Error(`Not a regular expression: ${r.pattern} (${r.rule})`);
	const added = { cases: 0, rules: 0, positions: 0 };
	return db.transaction(() => {
		const byRef = new Map<string, number>();
		for (const { ref, at, ...c } of file.cases) {
			const quote = c.quote || c.before;
			const old = db
				.select({ id: cases.id })
				.from(cases)
				.where(
					and(
						eq(cases.slug, c.slug),
						eq(cases.quote, quote),
						eq(cases.comment, c.comment),
						eq(cases.after, c.after),
					),
				)
				.get();
			const id =
				old?.id ??
				db
					.insert(cases)
					.values({ ...c, quote, status: "accepted", ...(at ? { createdAt: at } : {}) })
					.returning({ id: cases.id })
					.get().id;
			if (!old) added.cases++;
			if (ref) byRef.set(ref, id);
		}
		for (const { cases: refs, ...r } of file.rules) {
			if (db.select({ id: rules.id }).from(rules).where(eq(rules.rule, r.rule)).get()) continue;
			const { id } = db
				.insert(rules)
				.values({ ...r, scope: "always", status: "proposed" })
				.returning({ id: rules.id })
				.get();
			for (const ref of refs) {
				const caseId = byRef.get(ref);
				if (caseId === undefined)
					throw new Error(`»${r.rule}« names a case that isn't in the file: ${ref}`);
				db.insert(ruleCases).values({ ruleId: id, caseId }).onConflictDoNothing().run();
			}
			added.rules++;
		}
		for (const p of file.positions) {
			if (
				db
					.select({ id: positions.id })
					.from(positions)
					.where(eq(positions.position, p.position))
					.get()
			)
				continue;
			db.insert(positions)
				.values({ ...p, status: "proposed" })
				.run();
			added.positions++;
		}
		return added;
	});
}
