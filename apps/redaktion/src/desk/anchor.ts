/**
 * Where a selected passage sits in the essay's Markdown.
 *
 * The owner selects rendered text; the revision edits Markdown. Both are compared as plain
 * text with single spaces, and every plain character remembers the Markdown offset it came
 * from, so a selection that crosses a link, a footnote mark or italics is still found.
 */

export interface PlainText {
	text: string;
	/** offsets[i] is where text[i] stands in the Markdown. */
	offsets: number[];
}

/** Markdown that is not read as words, longest first. Each match is dropped or shortened. */
const SYNTAX: Array<{
	re: RegExp;
	keep: (m: RegExpExecArray) => { from: number; to: number } | null;
}> = [
	{ re: /```[\s\S]*?```/y, keep: () => null },
	{ re: /!\[[^\]]*\]\([^)]*\)(?:\{[^}]*\})?/y, keep: () => null },
	{ re: /\[\^[^\]]+\]:?/y, keep: () => null },
	{
		re: /\[([^\]]+)\]\([^)\s]*(?:\s+"[^"]*")?\)/y,
		keep: (m) => ({ from: 1, to: 1 + (m[1]?.length ?? 0) }),
	},
	{ re: /(?<=^|\n)(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+\.[ \t]+)/y, keep: () => null },
	{ re: /\*{1,3}|_{1,3}(?=\S)|(?<=\S)_{1,3}|`/y, keep: () => null },
];

export function plainText(markdown: string): PlainText {
	const chars: string[] = [];
	const offsets: number[] = [];
	const push = (char: string, offset: number) => {
		if (/\s/.test(char)) {
			if (chars.length === 0 || chars[chars.length - 1] === " ") return;
			chars.push(" ");
		} else chars.push(char);
		offsets.push(offset);
	};
	const walk = (from: number, to: number) => {
		let i = from;
		while (i < to) {
			const hit = SYNTAX.map((rule) => {
				rule.re.lastIndex = i;
				const m = rule.re.exec(markdown);
				return m && m[0].length > 0 && i + m[0].length <= to ? { m, keep: rule.keep(m) } : null;
			}).find((x) => x !== null);
			if (!hit) {
				push(markdown[i] ?? "", i);
				i++;
				continue;
			}
			if (hit.keep) walk(i + hit.keep.from, i + hit.keep.to);
			i += hit.m[0].length;
		}
	};
	walk(0, markdown.length);
	return { text: chars.join(""), offsets };
}

export const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();

/** The page sets straight quotes as »…« and ’, sign for sign, so positions still agree. */
const sameQuotes = (text: string) => text.replace(/[»«“”„]/g, '"').replace(/[’‘]/g, "'");

/** Straight quotes as the site sets them. Sign for sign, so a selection can be found again. */
export function setQuotes(text: string): string {
	let open = false;
	return text
		.replace(/"/g, () => {
			open = !open;
			return open ? "»" : "«";
		})
		.replace(/'/g, "’");
}

export interface Anchor {
	quote: string;
	/** Up to 40 plain characters on each side, to tell two equal passages apart. */
	prefix: string;
	suffix: string;
}

/** How many characters two strings share, from the end or the start. */
function shared(a: string, b: string, side: "end" | "start"): number {
	let n = 0;
	const at = (s: string, i: number) => (side === "end" ? s[s.length - 1 - i] : s[i]);
	while (n < a.length && n < b.length && at(a, n) === at(b, n)) n++;
	return n;
}

/** Where an anchored passage stands in plain text with single spaces, or null. */
export function find(plain: string, anchor: Anchor): { from: number; to: number } | null {
	const text = sameQuotes(plain);
	const quote = sameQuotes(squeeze(anchor.quote));
	const prefix = sameQuotes(anchor.prefix).trimEnd();
	const suffix = sameQuotes(anchor.suffix).trimStart();
	if (!quote) return null;
	let best: { at: number; score: number } | null = null;
	for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
		const score =
			shared(text.slice(0, at).trimEnd(), prefix, "end") +
			shared(text.slice(at + quote.length).trimStart(), suffix, "start");
		if (!best || score > best.score) best = { at, score };
	}
	return best && { from: best.at, to: best.at + quote.length };
}

/** The Markdown range of an anchored passage, or null when the words are gone. */
export function locate(markdown: string, anchor: Anchor): { start: number; end: number } | null {
	const { text, offsets } = plainText(markdown);
	const hit = find(text, anchor);
	const start = hit && offsets[hit.from];
	const last = hit && offsets[hit.to - 1];
	return typeof start === "number" && typeof last === "number" ? { start, end: last + 1 } : null;
}

/** The blocks (paragraphs, headings, quotes) that a range touches, as one range. */
export function enclosingBlocks(
	markdown: string,
	range: { start: number; end: number },
): { start: number; end: number } {
	const before = markdown.lastIndexOf("\n\n", range.start);
	const after = markdown.indexOf("\n\n", Math.max(range.end - 1, 0));
	return { start: before === -1 ? 0 : before + 2, end: after === -1 ? markdown.length : after };
}
