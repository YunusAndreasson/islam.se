/**
 * Pure Arabic-text helpers shared by the Astro runtime and the `sync-verses`
 * authoring script. No Astro imports here — this file must be loadable by a
 * plain `tsx` process (the script) as well as by the site build.
 */

/** One word's recitation window: [wordNumber (1-based), startMs, endMs]. */
export type Segment = [word: number, start: number, end: number];

/** A token of voweled Uthmanic text: a recited word (carries a 1-based `word`
 *  index matching QUL segment numbering) or a sign that stands on its own
 *  (`word: null`, rendered but never highlighted). */
interface VerseToken {
	text: string;
	word: number | null;
}

/**
 * Split voweled Uthmanic text into words and signs, numbering the words from `first` in
 * recitation order. A token counts as a word when it contains at least one Arabic base
 * letter (U+0621–U+064A); a pause mark (ۖ ۗ ۚ …, U+06D6+), the star that opens a section (۞)
 * and the sign of prostration (۩) carry none and are skipped in the numbering. This mirrors
 * QUL's word segmentation, so token index N lines up with segment `word` N — `sync-verses`
 * asserts the counts match per verse.
 */
function tokenizeArabic(text: string, first = 1): VerseToken[] {
	const hasLetter = /[ء-ي]/;
	let word = first;
	return text
		.split(/\s+/)
		.filter(Boolean)
		.map((t) => ({ text: t, word: hasLetter.test(t) ? word++ : null }));
}

/** How many letters each word has, in order. Their number is the count of recited words. */
export function wordLengths(text: string): number[] {
	return tokenizeArabic(text)
		.filter((t) => t.word !== null)
		.map((t) => t.text.match(/[ء-يٱ]/g)?.length ?? 1);
}

/** A token as the player sets it: the text, and what stands after it. */
interface SetToken extends VerseToken {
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
 * Amiri Quran draws around the digits that follow it).
 *
 * @param text One ayah a line, as quran-verses.json holds a quoted range.
 * @param from The first ayah's number.
 */
export function setVerse(text: string, from: number): SetToken[] {
	const out: SetToken[] = [];
	let words = 0;
	for (const [i, ayah] of text.split("\n").entries()) {
		const tokens = tokenizeArabic(ayah, words + 1);
		for (const [j, token] of tokens.entries()) {
			const previous = out.at(-1);
			if (token.word === null && j > 0 && previous) previous.after = "";
			if (token.word !== null) words = token.word;
			out.push({ ...token, ayahEnd: false, after: " " });
		}
		const last = out.at(-1);
		if (last) last.after = "\u00a0";
		out.push({
			text: `\u06dd${arabicDigits(from + i)}`,
			word: null,
			ayahEnd: true,
			after: " ",
		});
	}
	return out;
}
