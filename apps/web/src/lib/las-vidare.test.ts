import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LAS_VIDARE_ANTAL, lasVidare } from "./las-vidare";
import { SVAR_BILD } from "./svar";

const DATA = new URL("../../../../data/", import.meta.url);
const IMAGES = new URL("../assets/images/", import.meta.url);

function manuscripts(dir: string) {
	return readdirSync(new URL(`${dir}/`, DATA))
		.filter((name) => name.endsWith(".md"))
		.map((name) => {
			const text = readFileSync(new URL(`${dir}/${name}`, DATA), "utf8");
			return { id: name.replace(/\.md$/, ""), front: text.split(/^---$/m)[1] ?? "" };
		});
}

/** A list of slugs in the frontmatter, as every manuscript writes them. */
function list(front: string, field: string): string[] {
	const block = new RegExp(`^${field}:\\n((?: {2}- .*\\n?)+)`, "m").exec(front)?.[1] ?? "";
	return [...block.matchAll(/- "?([^"\n]+)"?/g)].map((m) => m[1] ?? "");
}

const pictured = (path: string) => existsSync(new URL(`${path}.webp`, IMAGES));

const FORDJUPNINGAR = manuscripts("fordjupning").map(({ id, front }) => ({
	id,
	related: list(front, "related"),
	/** The file its photograph comes from: its own, or a borrowed essay's. */
	photo: pictured(`fordjupning/${id}`)
		? `fordjupning/${id}`
		: /^heroEssay: "?([\w-]+)/m.exec(front)?.[1],
}));
const PHOTO = new Map(FORDJUPNINGAR.map((f) => [f.id, f.photo]));

const ROWS = manuscripts("svar").map(({ id, front }) => {
	const borrowed = SVAR_BILD.get(id);
	const shown = borrowed && ("essay" in borrowed ? borrowed.essay : borrowed.fordjupning);
	const row = lasVidare({ id, essays: list(front, "essays") }, FORDJUPNINGAR, {
		pictured: new Set(FORDJUPNINGAR.filter((f) => f.photo).map((f) => f.id)),
		shown,
	});
	const photos = [...row.essays, ...row.fordjupningar.map((slug) => PHOTO.get(slug) ?? "")];
	const top = borrowed && ("essay" in borrowed ? borrowed.essay : PHOTO.get(borrowed.fordjupning));
	return { id, photos, essays: row.essays, listed: list(front, "essays"), top };
});

// An answer whose row holds two cards shows none (LasVidare.astro), and nothing on the page
// says so: this is where a new answer is told that it needs its essays chosen.
describe("»Läs vidare« under an answer", () => {
	it("finds the answers", () => {
		expect(ROWS.length).toBeGreaterThan(50);
	});

	it.each(ROWS)("sets three pictures under $id", ({ id, photos, essays, listed, top }) => {
		expect(photos.length, `${id} needs essays chosen by hand in \`essays\``).toBe(LAS_VIDARE_ANTAL);
		expect(new Set(photos).size, `${id} shows one photograph twice`).toBe(photos.length);
		expect(photos, `${id} repeats the photograph over its own answer`).not.toContain(top);
		expect(essays, `${id} lists an essay the row has no room for`).toEqual(listed);
		for (const slug of essays) expect(pictured(slug), `${slug} has no cover`).toBe(true);
	});
});
