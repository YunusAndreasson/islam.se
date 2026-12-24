import { describe, expect, it } from "vitest";
import { splitLinks } from "./links.ts";

describe("links in what the models write", () => {
	it("keeps a Markdown link's name and shortens a bare address to its host", () => {
		expect(splitLinks("See [Fatwa 1](https://a.se/1), and https://www.b.se/%D9%85.")).toEqual([
			"See ",
			{ url: "https://a.se/1", name: "Fatwa 1" },
			", and ",
			{ url: "https://www.b.se/%D9%85", name: "b.se" },
			".",
		]);
	});
	it("leaves text without links alone", () => {
		expect(splitLinks("al-Mabsūṭ [16:55]")).toEqual(["al-Mabsūṭ [16:55]"]);
	});
});
