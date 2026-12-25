/**
 * rehype-quran-verse: under every quoted verse of the Quran, the verse in Arabic and al-Nufais
 * reciting it. The author adds nothing: the verse is quoted in Swedish and cited the way
 * the texts always cite (lib/verse-citation.ts), and `pnpm sync-verses`, which finds the
 * verses with the same `quotedVerses` as this plugin, has fetched the text and the
 * recitation into src/data/quran-verses.json.
 *
 * Runs as rehype (not remark) so it can read the rendered footnote section: GFM footnote
 * definitions become <li id="user-content-fn-N"> and the inline marks become
 * <a data-footnote-ref href="#user-content-fn-N">.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type VerseCitation, verseInAttribution, verseInNote } from "../lib/verse-citation";
import { type RecitedVerse, versePlayer } from "../lib/verse-player";
import { childrenOf, type HastElement, type HastNode, isElement, isText } from "./hast";

// Read defensively, so a first build before the file exists sets no players instead of failing.
const VERSES: Record<string, RecitedVerse> = (() => {
	try {
		const path = fileURLToPath(new URL("../data/quran-verses.json", import.meta.url));
		return JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return {};
	}
})();

/** Concatenated text content of a subtree. */
const textOf = (node: HastNode): string =>
	isText(node) ? node.value : childrenOf(node).map(textOf).join("");

function isFootnotesSection(node: HastNode): node is HastElement {
	if (!isElement(node) || node.tagName !== "section") return false;
	const { dataFootnotes, className } = node.properties ?? {};
	return (
		dataFootnotes !== undefined || (Array.isArray(className) && className.includes("footnotes"))
	);
}

/** Each footnote id (»user-content-fn-1«) that cites a verse, and the verse. */
function citingNotes(section: HastElement): Map<string, VerseCitation> {
	const notes = new Map<string, VerseCitation>();
	const walk = (node: HastNode): void => {
		if (!(isElement(node) && node.tagName === "li")) {
			for (const child of childrenOf(node)) walk(child);
			return;
		}
		const id = node.properties?.id;
		if (typeof id !== "string" || !id.includes("fn-")) return;
		const cited = verseInNote(textOf(node).trim());
		if (cited) notes.set(id, cited);
	};
	walk(section);
	return notes;
}

// Any quotation mark. This site renders Swedish guillemets as »opening … closing«; curly and
// straight pairs are included so the gate holds before smartypants as after it.
const QUOTE_MARK = /[«»“”‘’"']/u;

/** Ayahs (ordered, de-duped) GENUINELY QUOTED inside one top-level block. A footnote
 *  marker annotates the text back to the previous marker (or the block start); the
 *  verse counts as quoted when that span carries a quotation mark — or when the
 *  marker sits inside a blockquote, where the block itself is the quote and no inline
 *  marks appear. A verse merely cited after a paraphrase has no quotation in its span
 *  and is dropped, so no orphan player is injected.
 *
 *  Span-based, not "the character right before the marker": authors often close the
 *  quote and then add an attribution before the marker — »…visar,« säger Koranen.[n]
 *  — and that verse is still quoted. The walk is in document order, so `span` always
 *  holds the text from the previous marker up to the current one; every marker
 *  (Quran or not) closes a span. */
function versesInBlock(block: HastNode, notes: Map<string, VerseCitation>): VerseCitation[] {
	const out = new Map<string, VerseCitation>();
	let span = "";
	const walk = (node: HastNode, inQuote: boolean): void => {
		if (isText(node)) {
			span += node.value;
			return;
		}
		const el = isElement(node) ? node : null;
		if (el?.tagName === "a" && el.properties?.dataFootnoteRef !== undefined) {
			const { href } = el.properties;
			const cited = notes.get(typeof href === "string" ? href.replace(/^#/, "") : "");
			if (cited && !out.has(cited.ayahKey) && (inQuote || QUOTE_MARK.test(span))) {
				out.set(cited.ayahKey, cited);
			}
			span = ""; // the marker closes the span it annotates; skip its digit text
			return;
		}
		for (const child of childrenOf(node)) walk(child, inQuote || el?.tagName === "blockquote");
	};
	walk(block, false);
	return [...out.values()];
}

/** The verse a blockquote attributes itself to.
 *
 *  The attribution CLOSES the quote, but it is usually not its own paragraph: markdown
 *  joins consecutive `>` lines into one paragraph separated by a soft break, while the
 *  pages that leave a blank `>` line get two <p>s. So match the END of the last paragraph:
 *  that covers both spellings and any separator. */
function attributedVerse(block: HastElement): string | null {
	if (block.tagName !== "blockquote") return null;
	const last = childrenOf(block).findLast((c) => isElement(c) && c.tagName === "p");
	return last ? verseInAttribution(textOf(last)) : null;
}

/** A verse quoted in the text, and the top-level block that quotes it. */
export interface QuotedVerse extends VerseCitation {
	block: HastNode;
	/** The block itself ends with the reference (»— Koranen 2:255«). */
	attributed: boolean;
}

/** Every verse the document quotes, whether or not it has been fetched. */
export function quotedVerses(tree: HastNode): QuotedVerse[] {
	const blocks = childrenOf(tree);
	const section = blocks.find(isFootnotesSection);
	const notes = section ? citingNotes(section) : new Map<string, VerseCitation>();
	return blocks.flatMap((block): QuotedVerse[] => {
		if (block === section || !isElement(block)) return [];
		const ayahKey = attributedVerse(block);
		return ayahKey
			? [{ ayahKey, refName: "", block, attributed: true }]
			: versesInBlock(block, notes).map((verse) => ({ ...verse, block, attributed: false }));
	});
}

const missing = new Set<string>();

export function rehypeQuranVerse() {
	return (tree: HastNode): void => {
		if (!("children" in tree && tree.children)) return;
		const quoted = quotedVerses(tree);
		tree.children = tree.children.flatMap((block) => [
			block,
			...quoted.flatMap(({ block: quoting, ayahKey, refName, attributed }) => {
				if (quoting !== block) return [];
				const verse = VERSES[ayahKey];
				if (verse) return [versePlayer(ayahKey, verse, { name: refName, cited: attributed })];
				if (!missing.has(ayahKey)) {
					missing.add(ayahKey);
					console.warn(`Koranen ${ayahKey} quoted without a recitation: run pnpm sync-verses.`);
				}
				return [];
			}),
		]);
	};
}
