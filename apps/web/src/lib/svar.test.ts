import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAKTA_SLUGS } from "./fakta";
import {
	answerSection,
	kortSvar,
	SVAR_BILD,
	SVAR_CATEGORIES,
	SVAR_FORDJUPNINGAR,
	SVAR_OPPNING,
	svarIngress,
	svarSeoMetadata,
} from "./svar";

const ANSWERS = readdirSync(new URL("../../../../data/svar/", import.meta.url))
	.filter((name) => name.endsWith(".md"))
	.map((name) => name.replace(/\.md$/, ""));

// Every answer opens under the kicker of the section it belongs to, as an essay opens under
// its ämne. The pillars' overview (`islams-fem-pelare`) opened without one, because the
// lookup matched a cluster's items and never its overview; `vad-ar-en-kadi` belonged to no
// category and stood alone at the foot of /svar/ under »Övriga frågor« (2026-11-20).
describe("svar sections", () => {
	it("finds the answers", () => {
		expect(ANSWERS.length).toBeGreaterThan(50);
	});

	it.each(ANSWERS)("gives %s a kicker", (id) => {
		expect(answerSection(id), `${id} opens with no section over its title`).not.toBeNull();
	});

	it("puts every answer outside /vad-ar-islam/ in a named /svar/ category, so »Övriga frågor« stays empty", () => {
		const listed = new Set(SVAR_CATEGORIES.flatMap((c) => c.ids));
		const unlisted = ANSWERS.filter((id) => !(FAKTA_SLUGS.has(id) || listed.has(id)));
		expect(
			unlisted,
			"these answers fall into the trailing »Övriga frågor«: add them to a category in lib/svar.ts",
		).toEqual([]);
	});
});

describe("the question index", () => {
	const themes = SVAR_CATEGORIES.filter((c) => c.form);
	const leads = themes.map((c) => c.lead);
	const opening = [SVAR_OPPNING.lead, ...SVAR_OPPNING.ord, ...SVAR_OPPNING.cards];
	const manuscript = (id: string) =>
		readFileSync(new URL(`../../../../data/svar/${id}.md`, import.meta.url), "utf8");
	const body = (id: string) => manuscript(id).split(/^---$/m).slice(2).join("---");

	it("sets only a theme's own questions in its pictures", () => {
		for (const { slug, lead, cards, ids } of themes) {
			for (const id of [lead, ...(cards ?? [])]) expect(ids, slug).toContain(id);
		}
	});

	it("shows no photograph twice", () => {
		const shown = [
			SVAR_OPPNING.lead,
			...SVAR_OPPNING.cards,
			...themes.flatMap((c) => [c.lead, ...(c.cards ?? [])]),
		].map((id) => {
			const bild = SVAR_BILD.get(id ?? "");
			expect(bild, `${id} stands with a photograph on /svar/ and has none`).toBeDefined();
			return JSON.stringify(bild);
		});
		shown.push(...SVAR_FORDJUPNINGAR.map((fordjupning) => JSON.stringify({ fordjupning })));
		expect(new Set(shown).size).toBe(shown.length);
	});

	it("opens on questions it has, and links the most searched", () => {
		for (const id of opening) {
			expect(ANSWERS, id).toContain(id);
		}
	});

	it("sets a lead question over its answer, in plain prose", () => {
		for (const id of [SVAR_OPPNING.lead, ...SVAR_OPPNING.ord, ...leads]) {
			const answer = svarIngress(body(id ?? ""));
			expect(answer.length, id).toBeGreaterThan(120);
			expect(answer.length, id).toBeLessThan(420);
			expect(answer, id).not.toMatch(/\*\*|\]\(|^#/);
		}
	});

	it("gives every question one line that says something", () => {
		for (const id of SVAR_CATEGORIES.flatMap((c) => c.ids)) {
			const description = /^description: "(.*)"$/m.exec(manuscript(id))?.[1];
			const line = kortSvar(id, (description ?? "").replaceAll('\\"', '"'));
			expect(line.length, `${id}: »${line}«`).toBeGreaterThan(25);
			expect(line, `${id} answers with a question`).not.toMatch(/\?$/);
			expect(line, `${id} describes the page instead of answering`).not.toMatch(
				/^(?:Så |Vad |Hur |Varför |Varifrån |När kan )/,
			);
		}
	});
});

describe("svar search metadata", () => {
	const fallback = { title: "Editorial title", description: "Editorial description" };

	it.each([
		["islams-fem-pelare", "Vilka är islams fem pelare?"],
		["vad-ar-hajj", "Hajj – islams vallfärd till Mecka"],
		["far-muslimska-man-ha-flera-fruar", "Hur många fruar får en muslimsk man ha?"],
		["far-muslimer-dricka-alkohol", "Får muslimer dricka alkohol?"],
	])("gives %s its GSC-backed search title", (slug, title) => {
		expect(svarSeoMetadata(slug, fallback).title).toBe(title);
	});

	it("leaves every unmeasured answer on its editorial metadata", () => {
		expect(svarSeoMetadata("vad-ar-sunna", fallback)).toBe(fallback);
	});
});
