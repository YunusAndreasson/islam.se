import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PARTS } from "./page-parts";

const squash = (text: string) => text.replace(/\s+/g, " ").replace(/([(,]) | (\))/g, "$1$2");

describe("the page below the fold", () => {
	it("names the same parts in the stylesheet and in the script", () => {
		// A part only the stylesheet knew would keep its rough height for as long as the page
		// is open; one only the script knew would be laid out twice for nothing.
		const css = readFileSync(new URL("../styles/layout.css", import.meta.url), "utf8");
		const rule =
			/:root\[data-js\]:not\(\[data-whole\]\)\s*:is\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)\s*\{\s*content-visibility: auto/.exec(
				css,
			);
		expect(rule, "layout.css lost the rule page-parts.ts undoes").not.toBeNull();
		expect(
			squash(rule?.[1] ?? "")
				.trim()
				.replace(/,(?=\S)/g, ", "),
		).toBe(PARTS);
	});
});
