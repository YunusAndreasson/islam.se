import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { asExample, EXAMPLE_SLUGS, SvarProducer } from "./svar-producer.js";
import { SvarFrontmatterSchema } from "./svar-schema.js";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const prompt = (name: string) => path(`../prompts/${name}.md`);

const producer = new SvarProducer({
	repoRoot: path("../../.."),
	promptFile: prompt("svar-author"),
	reviewPromptFile: prompt("svar-review"),
	standardFile: prompt("svar-standard"),
	houseRulesFile: path("../../../packages/orchestrator/prompts/house-rules.md"),
});

// The examples are live pages. One that is renamed, or edited out of the bounds the model is
// held to, would teach the wrong form without a word.
describe("the example pages", () => {
	it.each(EXAMPLE_SLUGS)("%s is in the form the model must answer in", (slug) => {
		const page = asExample(readFileSync(path(`../../../data/svar/${slug}.md`), "utf-8"));
		const json = /^---\n([\s\S]*?)\n---\n/.exec(page)?.[1] ?? "";
		expect(SvarFrontmatterSchema.safeParse(JSON.parse(json)).error?.issues).toBeUndefined();
		expect(page).not.toMatch(/^!\[/m);
		expect(json).not.toContain("publishedAt");
	});
});

describe("the system prompt", () => {
	it.each(["svar-author", "svar-review"])("%s carries the standard and the house rules", (task) => {
		const text = producer.systemPrompt(prompt(task));
		for (const tag of ["uppdrag", "kallor", "noggrannhet", "sprak", "format", "house_rules"])
			expect(text).toContain(`<${tag}>`);
		expect(text.match(/<example>/g)).toHaveLength(EXAMPLE_SLUGS.length);
	});

	it("leaves out the page that is being rewritten", () => {
		const text = producer.systemPrompt(prompt("svar-author"), EXAMPLE_SLUGS[0]);
		expect(text.match(/<example>/g)).toHaveLength(EXAMPLE_SLUGS.length - 1);
	});
});
