import { describe, expect, it } from "vitest";
import { buildArticle, cleanBody, rawHtml, slugify } from "./article.ts";

it("builds the file the site's schema reads", () => {
	const file = buildArticle({
		title: 'Vad "arv" betyder',
		description: "En kort ingress.",
		body: "Ett *ord* här.[^1]\n\n[^1]: En not.\n",
		category: "Rättvisa",
		publishedAt: "2026-12-24T08:00:00.000Z",
		imageAlt: "En hand.",
		imageCaption: "AI-genererad illustration.",
	});
	expect(file).toContain('title: "Vad »arv« betyder"\n');
	expect(file).toContain("wordCount: 3\n");
	expect(file.endsWith("[^1]: En not.\n")).toBe(true);
});

it("makes slugs the way the published ones look", () => {
	expect(slugify("Får man klaga inför Gud?")).toBe("far-man-klaga-infor-gud");
	expect(slugify("ʿUmars trädgård, år 638")).toBe("umars-tradgard-ar-638");
});

it("finds markup and script links, and leaves web addresses in angle brackets", () => {
	expect(
		rawHtml("Text <script>x</script> och [länk](javascript:alert(1)) men <https://a.se> går."),
	).toEqual(["<script>", "</script>", "javascript:alert(1"]);
	expect(rawHtml("Ett tal < 5 och > 3.")).toEqual([]);
});

describe("cleanBody", () => {
	it("drops the headline and the gap a cut leaves, and nothing else", () => {
		const body =
			"# Titel\n\nFörsta.\n\n\n\nAndra.\n\n## Rubrik\n\n```chart\na\n\n\nb\n```\n\nSist.\n";
		expect(cleanBody(body)).toBe(
			"Första.\n\nAndra.\n\n## Rubrik\n\n```chart\na\n\n\nb\n```\n\nSist.",
		);
	});
	it("closes the gap between two notes, and only there", () => {
		expect(cleanBody("Ett.[^1]\n\nTvå.[^2]\n\n[^1]: Källa.\n\n[^2]: Bok.\n\n[^3]: Bok.")).toBe(
			"Ett.[^1]\n\nTvå.[^2]\n\n[^1]: Källa.\n[^2]: Bok.\n[^3]: Bok.",
		);
	});
	it("leaves a text without a headline alone", () => {
		expect(cleanBody("Första.\n\n## Rubrik\n\nAndra.")).toBe("Första.\n\n## Rubrik\n\nAndra.");
	});
});
