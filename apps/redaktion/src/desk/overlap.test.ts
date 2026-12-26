import { expect, it } from "vitest";
import { openingKind, overlapNotes, sharedPhrases } from "./overlap.ts";

const essay = (slug: string, at: string, body: string) => ({
	slug,
	title: slug,
	text: `---\ntitle: "${slug}"\npublishedAt: "${at}"\n---\n${body}`,
});

it("finds a run of words an earlier essay already used, across Markdown", () => {
	const old = [
		essay(
			"a",
			"2026-10-01",
			"Han kom hem. Den *som* ber om natten står inte ensam i huset, sade hon.",
		),
	];
	expect(
		sharedPhrases("Så är det: den som ber om [natten](/x/) står inte ensam i huset. Slut.", old),
	).toEqual([{ phrase: "den som ber om natten står inte ensam i huset", slug: "a" }]);
});

it("notices three dated scenes in a row, and stays quiet about one", () => {
	const dated = (slug: string, at: string) => essay(slug, at, "Hösten 1741 reste en präst norrut.");
	const other = essay("d", "2026-09-01", "Vem äger en grav?");
	expect(openingKind("Natten till fredagen den 20 juni 1511 bad han.")).toBe("a dated scene");
	expect(
		overlapNotes("Våren 1902 kom brevet.", [
			dated("a", "2026-10-03"),
			dated("b", "2026-10-02"),
			other,
		])[0],
	).toMatch(/dated scene, like 2 of the last five/);
	expect(overlapNotes("Våren 1902 kom brevet.", [dated("a", "2026-10-03"), other])).toEqual([]);
});
