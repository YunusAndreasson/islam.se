import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { expect, test, vi } from "vitest";
import type { HastNode } from "./hast";
import { quotedVerses, rehypeQuranVerse } from "./rehype-quran-verse";

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkRehype);
const tree = async (text: string) => (await markdown.run(markdown.parse(text))) as HastNode;
const keys = async (text: string) => quotedVerses(await tree(text)).map((v) => v.ayahKey);

test("a verse quoted with a footnote is found, one only referred to is not", async () => {
	const text = `»Allah – ingen gud finns utom Han« står det.[^1] Natten nämns också.[^2]

[^1]: Koranen, al-Baqara 2:255.
[^2]: Koranen, al-Qadr 97:1.`;
	expect(await keys(text)).toEqual(["2:255"]);
});

test("a range in a footnote is one verse with its whole range", async () => {
	expect(
		await keys("> Herre, låt mig återvända.[^1]\n\n[^1]: Koranen, al-Muʾminūn 23:99–100."),
	).toEqual(["23:99-100"]);
});

test("the player names the reciter where the quotation has just given the reference", async () => {
	const text = `> "Allah – ingen gud finns utom Han."
> — Koranen 2:255

Slut.`;
	const root = await tree(text);
	rehypeQuranVerse()(root);
	const html = JSON.stringify(root);
	expect(html).toContain("Recitation: Ahmad al-Nufais");
	expect(html).toContain("Lyssna på Koranen 2:255, reciterad av Ahmad al-Nufais");
	expect(html.indexOf("quran-verse")).toBeLessThan(html.indexOf("Slut."));
});

test("a verse without a recitation is left out, and said once", async () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
	for (let i = 0; i < 2; i++) {
		const root = await tree('> "…"\n> — Koranen 114:99');
		rehypeQuranVerse()(root);
		expect(JSON.stringify(root)).not.toContain("quran-verse");
	}
	expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("pnpm sync-verses"));
});
