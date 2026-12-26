import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkHouseRules, readPublishedEssays } from "@islam-se/orchestrator";
import { renumberFootnotes } from "@islam-se/orchestrator/dist/text-patches.js";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { checks, essays, patches, versions } from "../db/schema.ts";
import { rawHtml } from "../desk/article.ts";
import { codeHits, rulesFor } from "../desk/lessons.ts";
import { overlapNotes } from "../desk/overlap.ts";
import { appRoot, articlesDir } from "./paths.ts";

interface Result {
	name: string;
	ok: boolean;
	/** A blocking check has to pass before the publish button works. */
	blocking: boolean;
	detail: string;
}

/** Run one of the repo's own checkers on the text as a file. */
function script(name: string, file: string, args: string[] = []): { ok: boolean; out: string } {
	const run = spawnSync("python3", [join(appRoot, "scripts", name), ...args, file], {
		encoding: "utf8",
		timeout: 90_000,
		cwd: appRoot,
	});
	if (run.error) return { ok: false, out: `The check could not run: ${run.error.message}` };
	const out = `${run.stdout}\n${run.stderr}`.replaceAll(file, "essay").trim();
	return { ok: run.status === 0, out: out.slice(0, 4000) };
}

/** Everything that can be checked without a model. */
export function runChecks(db: Db, versionId: number): Result[] {
	const version = db.select().from(versions).where(eq(versions.id, versionId)).get();
	if (!version) throw new Error(`There is no version ${versionId}.`);
	const essay = db.select().from(essays).where(eq(essays.id, version.essayId)).get();
	if (!essay) throw new Error(`There is no essay ${version.essayId}.`);
	const dir = mkdtempSync(join(tmpdir(), "redaktion-check-"));
	try {
		const file = join(dir, "essay.md");
		writeFileSync(
			file,
			`---\ntitle: ${JSON.stringify(version.title)}\ndescription: ${JSON.stringify(version.description)}\n---\n${version.body}\n`,
		);
		const results: Result[] = [];
		const add = (name: string, ok: boolean, blocking: boolean, detail: string) =>
			results.push({ name, ok, blocking, detail });

		const quran = script("check-quran-quotes.py", file);
		const bad = quran.out.split("\n").filter((line) => /^\s+(⛔|\?)\s/.test(line));
		add(
			"Quran quotations",
			quran.ok && bad.length === 0,
			true,
			bad.join("\n") || (quran.ok ? "" : quran.out),
		);
		const house = script("check-house-style.py", file, ["--severity", "error"]);
		add("House style", house.ok, true, house.ok ? "" : house.out);
		const charts = script("check-chart-sources.py", file, ["--offline"]);
		add("Figures and their sources", charts.ok, true, charts.ok ? "" : charts.out);
		const html = rawHtml(version.body);
		add("No HTML in the text", html.length === 0, true, html.join("\n"));

		const { dangling } = renumberFootnotes(version.body);
		add(
			"Every note has its source",
			dangling.length === 0,
			true,
			dangling.map((n) => `The mark ${n} has no note.`).join("\n"),
		);

		const doubts = db
			.select()
			.from(patches)
			.where(and(eq(patches.essayId, essay.id), eq(patches.status, "accepted")))
			.all()
			.filter((p) => p.checked && p.checked !== "holds" && version.body.includes(p.replacement));
		add(
			"What was changed after the sources were checked",
			doubts.length === 0,
			false,
			doubts
				.map((p) => `${p.checked}\n  ${p.replacement || `Taken out: ${p.original}`}`)
				.join("\n"),
		);

		const tics = script("check-language-tics.py", file);
		add("Language tics", tics.ok, false, tics.ok ? "" : tics.out);
		const findings = checkHouseRules(version.body, {
			description: version.description,
			checkDescription: true,
		});
		add(
			"House rules in prose",
			findings.length === 0,
			false,
			findings.map((f) => `${f.message}\n  ${f.excerpt}`).join("\n"),
		);
		const hits = codeHits(version.body, rulesFor(db, essay));
		add(
			"Your rules",
			hits.length === 0,
			false,
			hits.map((h) => `${h.rule.rule}\n  ${h.sentence}`).join("\n"),
		);
		const earlier = readPublishedEssays(articlesDir()).filter((e) => e.slug !== essay.slug);
		const notes = overlapNotes(version.body, earlier);
		add("Shared with earlier essays", notes.length === 0, false, notes.join("\n"));

		db.transaction(() => {
			db.delete(checks).where(eq(checks.versionId, versionId)).run();
			for (const r of results)
				db.insert(checks)
					.values({ ...r, essayId: essay.id, versionId })
					.run();
		});
		return results;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
