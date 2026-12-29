import { describe, expect, it } from "vitest";
import { largeSheets, sharedPieces, splitSharedStyles } from "./shared-styles";

const BASE = `.base{color:red}${".x{margin:0}".repeat(1000)}`;
const page = (...pieces: string[]) => `<head><style>${pieces.join("\n")}</style></head>`;
const pages = [page(".a{top:0}", BASE, ".b{top:0}"), page(BASE, ".c{top:0}"), page(BASE)];
const shared = sharedPieces(new Set(pages.flatMap(largeSheets)));

describe("the sheet every page shares", () => {
	it("gets an element of its own, with the rules around it in the order they were built", () => {
		expect([...shared]).toEqual([BASE]);
		expect(splitSharedStyles(pages[0] ?? "", shared)).toBe(
			`<head><style>.a{top:0}</style><style>${BASE}</style><style>.b{top:0}</style></head>`,
		);
	});

	it("leaves alone a page that is nothing but the shared sheet, and small sheets", () => {
		expect(splitSharedStyles(pages[2] ?? "", shared)).toBe(pages[2]);
		expect(splitSharedStyles("<style>.a{top:0}\n.b{top:0}</style>", shared)).toBe(
			"<style>.a{top:0}\n.b{top:0}</style>",
		);
	});

	it("never cuts through a rule", () => {
		const broken = page("@media print{", BASE, "}");
		expect(splitSharedStyles(broken, shared)).toBe(broken);
	});
});
