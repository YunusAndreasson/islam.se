import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type Collection = "svar" | "fordjupning";

/** One reason the house check stops a page. */
export interface HouseStop {
	rule: string;
	line: number;
	excerpt: string;
	fix: string;
}

export interface PlacedPage {
	filePath: string;
	/** Empty when the page went into its collection. */
	stops: HouseStop[];
}

/** The errors `pnpm lint:house` would raise on this file. Throws if the check cannot run. */
export function houseStops(repoRoot: string, filePath: string): HouseStop[] {
	const script = join(repoRoot, "scripts", "check-house-style.py");
	const run = spawnSync("python3", [script, "--json", "--severity", "error", filePath], {
		encoding: "utf-8",
		timeout: 60_000,
	});
	// 0 is clean and 1 is findings. Anything else means nobody has read the page.
	if (run.error || (run.status !== 0 && run.status !== 1))
		throw new Error(`house check did not run: ${run.error?.message ?? run.stderr.trim()}`);
	const [result] = JSON.parse(run.stdout) as Array<{ hits: HouseStop[] }>;
	if (!result) throw new Error(`house check did not read ${filePath}`);
	return result.hits;
}

/**
 * Write a finished page into data/<collection>/, unless the house check stops it. A stopped
 * page stays in data/stoppade/, where the site does not look: a mention of shia or sufism is
 * the editor's to approve, and a file in the collection ships with the next build.
 */
export function placePage(
	repoRoot: string,
	collection: Collection,
	slug: string,
	content: string,
): PlacedPage {
	const held = join(repoRoot, "data", "stoppade", collection, `${slug}.md`);
	mkdirSync(dirname(held), { recursive: true });
	writeFileSync(held, content, "utf-8");
	const stops = houseStops(repoRoot, held);
	if (stops.length > 0) return { filePath: held, stops };

	const filePath = join(repoRoot, "data", collection, `${slug}.md`);
	mkdirSync(dirname(filePath), { recursive: true });
	writeFileSync(filePath, content, "utf-8");
	return { filePath, stops };
}

/** What the editor needs to know about a stopped page, ready to print. */
export function describeStops({ filePath, stops }: PlacedPage): string {
	return [
		`the house check stopped the page (${stops.length}). It is kept in ${filePath}`,
		...stops.map((s) => `  ${s.line} ${s.rule}: ${s.excerpt}\n      → ${s.fix}`),
	].join("\n");
}
