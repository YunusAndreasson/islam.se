import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AMNEN } from "./amnen";
import type { Article } from "./articles";
import { AMNE_URVAL, DAGENS_URVAL, essaerUrval, urvalIndex } from "./urval";

// The real essays, read from disk: articles.ts needs Astro's content layer.
const essaysDir = join(import.meta.dirname, "../../../../data/articles");
const imagesDir = join(import.meta.dirname, "../assets/images");
const covers = new Set(readdirSync(imagesDir).map((f) => f.replace(/\.[^.]+$/, "")));
const articles = readdirSync(essaysDir)
	.filter((f) => f.endsWith(".md"))
	.map((f) => {
		const slug = f.slice(0, -3);
		const category = /^category:\s*"?([^"\n]+)"?$/m.exec(
			readFileSync(join(essaysDir, f), "utf8"),
		)?.[1];
		return {
			slug,
			category,
			entry: { data: { category } },
			...(covers.has(slug) ? { heroImage: {} } : {}),
		} as unknown as Article;
	});
const bySlug = new Map(articles.map((a) => [a.slug, a]));
const day = (i: number) => new Date(Date.UTC(2026, 11, 24 + i, 12));

describe("Dagens urval", () => {
	it("sets four pictured essays from four ämnen beside each other", () => {
		for (const { lead, cards } of DAGENS_URVAL) {
			const essays = [lead, ...cards].map((slug) => bySlug.get(slug));
			expect(
				essays.every((e) => e?.heroImage),
				`${lead}: an essay without a cover`,
			).toBe(true);
			expect(new Set(essays.map((e) => e?.category)).size, lead).toBe(4);
		}
	});

	it("uses no essay in two sets", () => {
		const all = DAGENS_URVAL.flatMap(({ lead, cards }) => [lead, ...cards]);
		expect(new Set(all).size).toBe(all.length);
	});

	it("turns at midnight in Stockholm, in winter and in summer", () => {
		for (const midnight of ["2026-12-24T00:00:00+01:00", "2027-07-01T00:00:00+02:00"]) {
			const at = Date.parse(midnight);
			const before = urvalIndex(new Date(at - 1));
			expect(urvalIndex(new Date(at))).not.toBe(before);
			expect(urvalIndex(new Date(at + 86_399_000))).toBe(urvalIndex(new Date(at)));
		}
	});

	it("never repeats from one day to the next, and gives a weekday every set in turn", () => {
		for (let i = 0; i < 400; i++) expect(urvalIndex(day(i))).not.toBe(urvalIndex(day(i + 1)));
		const sundays = Array.from({ length: 7 }, (_, week) => urvalIndex(day(3 + week * 7)));
		expect(new Set(sundays).size).toBe(DAGENS_URVAL.length);
	});
});

describe("the ämnen on /essaer/", () => {
	it("picks pictured essays of the ämne itself", () => {
		for (const { slug, name } of AMNEN) {
			const picks = AMNE_URVAL[slug] ?? [];
			expect(picks.length, slug).toBeGreaterThan(0);
			for (const pick of picks) {
				expect(bySlug.get(pick)?.category, pick).toBe(name);
				expect(bySlug.get(pick)?.heroImage, `${pick} has no cover`).toBeDefined();
			}
		}
	});

	it("fills every row on every day and shows no essay twice", () => {
		for (let i = 0; i < 49; i++) {
			const { lead, cards, amnen } = essaerUrval(articles, day(i));
			const shown = [lead, ...cards];
			expect(amnen.map((s) => s.amne.slug)).toEqual(AMNEN.map((a) => a.slug));
			for (const section of amnen) {
				expect(section.cards, `${section.amne.name}, day ${i}`).toHaveLength(3);
				// Norden has three essays and shows them as equals.
				expect(Boolean(section.lead), section.amne.name).toBe(section.amne.name !== "Norden");
				shown.push(...(section.lead ? [section.lead] : []), ...section.cards);
			}
			expect(shown.every((e) => e.heroImage)).toBe(true);
			expect(new Set(shown).size).toBe(shown.length);
		}
	});
});
