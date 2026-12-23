import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { hoverWhereItHovers } from "./postcss-hover";

const run = (css: string) =>
	postcss([hoverWhereItHovers()])
		.process(css, { from: undefined })
		.css.replace(/\s*([{}])\s*/g, " $1 ")
		.replace(/\s+/g, " ")
		.trim();

describe("hoverWhereItHovers", () => {
	it("moves a hover rule under the media query", () => {
		expect(run("a:hover { color: red }")).toBe("@media (hover: hover) { a:hover { color: red } }");
	});

	it("keeps the other states of a list for everyone", () => {
		expect(run("a:hover, a:focus-visible { color: red }")).toBe(
			"a:focus-visible { color: red } @media (hover: hover) { a:hover { color: red } }",
		);
		expect(run("a:is(:hover, :focus-visible, [aria-current]) b { color: red }")).toBe(
			"a:is(:focus-visible, [aria-current]) b { color: red } " +
				"@media (hover: hover) { a:is(:hover, :focus-visible, [aria-current]) b { color: red } }",
		);
	});

	it("reaches a nested rule and a hover inside :has()", () => {
		expect(run(".a { color: blue; &:hover { color: red } }")).toBe(
			".a { color: blue; @media (hover: hover) { &:hover { color: red } } }",
		);
		expect(run(".a:has(.b:hover, .c:hover) .d { color: red }")).toBe(
			"@media (hover: hover) { .a:has(.b:hover, .c:hover) .d { color: red } }",
		);
	});

	it("leaves a rule alone that already asks, and one that does not hover", () => {
		const asked = "@media (hover: hover) { a:hover { color: red } }";
		expect(run(asked)).toBe(asked);
		expect(run("a:active { color: red }")).toBe("a:active { color: red }");
	});
});
