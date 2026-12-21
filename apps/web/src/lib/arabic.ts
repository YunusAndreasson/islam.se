/**
 * Pure Arabic-text helpers shared by the Astro runtime and the `sync-verses`
 * authoring script. No Astro imports here — this file must be loadable by a
 * plain `tsx` process (the script) as well as by the site build.
 */

/** One word's recitation window: [wordNumber (1-based), startMs, endMs]. */
export type Segment = [word: number, start: number, end: number];

/** A token of voweled Uthmanic text: a recited word (carries a 1-based `word`
 *  index matching QUL segment numbering) or a standalone pause/waqf mark
 *  (`word: null`, rendered but never highlighted). */
interface VerseToken {
	text: string;
	word: number | null;
}

/**
 * Split voweled Uthmanic text into word and waqf tokens, assigning each word a
 * 1-based index in recitation order. A token counts as a word when it contains
 * at least one Arabic base letter (U+0621–U+064A); standalone pause marks
 * (ۖ ۗ ۚ …, U+06D6+) carry only combining/symbol codepoints and are skipped in
 * the numbering. This mirrors QUL's word segmentation, so token index N lines up
 * with segment `word` N — `sync-verses` asserts the counts match per verse.
 */
function tokenizeArabic(text: string): VerseToken[] {
	const hasLetter = /[ء-ي]/;
	let word = 0;
	return text
		.split(/\s+/)
		.filter(Boolean)
		.map((t) => (hasLetter.test(t) ? { text: t, word: ++word } : { text: t, word: null }));
}

/** A token as the player sets it: the text, and what stands after it. */
export interface SetToken extends VerseToken {
	/** The roundel that closes an ayah. */
	ayahEnd: boolean;
	/** Nothing before a pause mark, which stands on its word (the source text spaces it off,
	 *  and it hung over the gap); a no-break space before a roundel, which never opens a line. */
	after: "" | " " | "\u00a0";
}

const ARABIC_ZERO = 0x0660;
const arabicDigits = (n: number): string =>
	[...String(n)].map((d) => String.fromCodePoint(ARABIC_ZERO + Number(d))).join("");

/**
 * The verse as a mushaf sets it: every ayah closed by its numbered roundel (U+06DD, which
 * Amiri Quran draws around the digits that follow it). `wordsPerAyah` holds one count per
 * ayah, in order; `from` is the first ayah's number.
 */
export function setVerse(text: string, from: number, wordsPerAyah: readonly number[]): SetToken[] {
	const tokens = tokenizeArabic(text);
	const total = wordsPerAyah.reduce((a, b) => a + b, 0);
	const words = tokens.filter((t) => t.word !== null).length;
	if (total !== words) {
		throw new Error(`Ayah ${from}: ${words} words in the text, ${total} in the ayah counts.`);
	}
	const out: SetToken[] = [];
	let ayah = 0;
	let end = wordsPerAyah[0] ?? 0;
	const close = (): void => {
		const last = out.at(-1);
		if (last) last.after = "\u00a0";
		out.push({
			text: `\u06dd${arabicDigits(from + ayah)}`,
			word: null,
			ayahEnd: true,
			after: " ",
		});
		ayah += 1;
		end += wordsPerAyah[ayah] ?? 0;
	};
	// A pause mark belongs to the ayah before it, so an ayah closes at the next one's first word.
	for (const token of tokens) {
		if (token.word !== null && token.word > end) close();
		const previous = out.at(-1);
		if (token.word === null && previous) previous.after = "";
		out.push({ ...token, ayahEnd: false, after: " " });
	}
	close();
	return out;
}

/** Number of recited words in a verse — the highest word index `tokenizeArabic`
 *  assigns. Used to validate that the text and the QUL segment data agree. */
export function wordCount(text: string): number {
	return tokenizeArabic(text).reduce((n, t) => (t.word ? n + 1 : n), 0);
}
