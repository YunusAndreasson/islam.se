import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Link, Text } from "mdast";
import { describe, expect, it } from "vitest";
import { remarkHeadlineLinks } from "../plugins/remark-headline-links";
import { headlines, withHeadlineLinks } from "./headlines";

const DATA = join(import.meta.dirname, "../../../../data");
const manuscriptTitles = ["articles", "fordjupning", "svar"].flatMap((dir) =>
	readdirSync(join(DATA, dir))
		.filter((file) => file.endsWith(".md"))
		.map((file) => {
			const match = /^title:\s*"(.*)"\s*$/m.exec(readFileSync(join(DATA, dir, file), "utf-8"));
			return match?.[1] ?? "";
		}),
);

describe("headlines", () => {
	it("only names manuscripts that exist, so no headline is silently dropped", () => {
		expect([...headlines.keys()].filter((title) => !manuscriptTitles.includes(title))).toEqual([]);
	});

	it("gives every page its own headline", () => {
		const published = manuscriptTitles.map((title) => headlines.get(title) ?? title);
		expect(published.filter((title, i) => published.indexOf(title) !== i)).toEqual([]);
	});

	it("cites an essay by the headline readers see", () => {
		const cited = headlines.get("Guden som gick sönder");
		expect(withHeadlineLinks('essän "[Guden som gick sönder](/guden-som-gick-sonder/)"')).toBe(
			`essän "[${cited}](/guden-som-gick-sonder/)"`,
		);

		const label: Text = { type: "text", value: "Guden som gick sönder" };
		const link: Link = { type: "link", url: "/guden-som-gick-sonder/", children: [label] };
		remarkHeadlineLinks()({ type: "root", children: [link] });
		expect(label.value).toBe(cited);
	});

	it("leaves other link text alone", () => {
		const text = "[Guden som gick sönder](https://example.org/) och [bönetider](/bonetider/)";
		expect(withHeadlineLinks(text)).toBe(text);
	});
});
