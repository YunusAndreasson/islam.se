import { expect, it } from "vitest";
import { markdownTwinPath } from "./markdown-twin";

it("points an essay at its hand-authored twin and a directory page at its index.md", () => {
	expect(markdownTwinPath("/alis-princip/", "alis-princip")).toBe("/alis-princip.md");
	expect(markdownTwinPath("/")).toBe("/index.md");
	expect(markdownTwinPath("/svar/")).toBe("/svar/index.md");
});

it("advertises no twin for pages that are not written as a directory", () => {
	expect(markdownTwinPath("/404/")).toBeUndefined();
	expect(markdownTwinPath("/404.html")).toBeUndefined();
});
