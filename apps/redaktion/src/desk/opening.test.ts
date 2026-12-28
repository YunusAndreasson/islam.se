import { describe, expect, it } from "vitest";
import { misfit, splitOpening, unfit } from "./opening.ts";

const words = (n: number) => Array.from({ length: n }, () => "ord").join(" ");
const body = `${words(50)}[^1]\n\n${words(20)}\n\n## Nyckeln\n\nResten.\n\n[^1]: Källa.`;

describe("the opening of an essay", () => {
	it("is everything before the first heading, and joins the rest again", () => {
		const parts = splitOpening(body);
		expect(parts?.opening.endsWith("ord")).toBe(true);
		expect(`${parts?.opening}\n\n${parts?.rest}`).toBe(body);
	});

	it("is left alone when there is no heading or it is too short or long to swap", () => {
		expect(splitOpening(words(80))).toBeNull();
		expect(splitOpening("Kort.\n\n## Rubrik")).toBeNull();
		expect(splitOpening(`${words(500)}\n\n## Rubrik`)).toBeNull();
	});

	it("does not go on with a rewrite that lost its notes or its length", () => {
		expect(misfit(`${words(600)}[^1]\n\n[^1]: Källa.`)).toBe("");
		expect(misfit(`${words(600)}[^2]\n\n[^1]: Källa.`)).toContain("2");
		expect(misfit(words(100))).toContain("words");
	});

	it("cannot be replaced by one with markup or unknown notes", () => {
		expect(unfit("En mening.[^1]", body)).toBe("");
		expect(unfit("En mening.[^4]", body)).toContain("4");
		expect(unfit("## Rubrik\n\nText", body)).toContain("heading");
		expect(unfit("Text <b>fet</b>", body)).toContain("markup");
	});
});
