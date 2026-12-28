import { expect, test } from "vitest";
import versesJson from "../data/quran-verses.json";
import { setVerse } from "./arabic";
import { parseVerseKey } from "./verse-citation";

const verses = versesJson as unknown as Record<
	string,
	{ textArabic: string; segments: [number, number, number][] }
>;
const verseTokens = (key: string, text: string) => setVerse(text, parseVerseKey(key).from);

test("every synced verse closes each ayah with its own number", () => {
	for (const [key, { textArabic }] of Object.entries(verses)) {
		const tokens = verseTokens(key, textArabic);
		const { from, to } = parseVerseKey(key);
		const numbers = tokens
			.filter((t) => t.ayahEnd)
			.map((t) =>
				Number([...t.text.slice(1)].map((d) => (d.codePointAt(0) ?? 0) - 0x0660).join("")),
			);
		expect(numbers, key).toEqual(Array.from({ length: to - from + 1 }, (_, i) => from + i));
		// The recited text itself is untouched.
		expect(
			tokens
				.filter((t) => !t.ayahEnd)
				.map((t) => t.text)
				.join(" "),
			key,
		).toBe(textArabic.split(/\s+/).filter(Boolean).join(" "));
	}
});

test("al-Ikhlās breaks after aḥad, aṣ-ṣamad, yūlad and aḥad", () => {
	const text = verses["112:1-4"]?.textArabic ?? "";
	const tokens = verseTokens("112:1-4", text);
	const lastWords = tokens.flatMap((t, i) => (t.ayahEnd ? [tokens[i - 1]?.word] : []));
	expect(lastWords).toEqual([4, 6, 10, 15]);
});

test("a roundel never opens a line", () => {
	const tokens = verseTokens("112:1-4", verses["112:1-4"]?.textArabic ?? "");
	for (const [i, t] of tokens.entries()) {
		if (t.ayahEnd) expect(tokens[i - 1]?.after).toBe("\u00a0");
	}
});

test("a pause mark stands on its word", () => {
	for (const [key, { textArabic }] of Object.entries(verses)) {
		const tokens = verseTokens(key, textArabic);
		for (const [i, t] of tokens.entries()) {
			const opens = i === 0 || tokens[i - 1]?.ayahEnd;
			if (!opens && t.word === null && !t.ayahEnd) expect(tokens[i - 1]?.after, key).toBe("");
		}
	}
});

test("the star that opens a section stands before its ayah, not on the one it follows", () => {
	const tokens = setVerse("قُلْ أَعُوذُ\n۞ مَلِكِ ٱلنَّاسِ ۩", 1);
	expect(tokens.map((t) => [t.word, t.after])).toEqual([
		[1, " "],
		[2, "\u00a0"],
		[null, " "],
		[null, " "],
		[3, " "],
		[4, ""],
		[null, "\u00a0"],
		[null, " "],
	]);
});

test("the text is the Uthmani one, which writes the joining alif", () => {
	expect(verses["1:1-7"]?.textArabic).toContain("\u0671");
});

test("where a verse has word times, every word lights, in order and once at a time", () => {
	for (const [key, { textArabic, segments }] of Object.entries(verses)) {
		if (segments.length === 0) continue;
		const words = verseTokens(key, textArabic).flatMap((t) => (t.word === null ? [] : [t.word]));
		expect(
			[...new Set(segments.map(([word]) => word))].sort((a, b) => a - b),
			key,
		).toEqual(words);
		for (const [i, [, start, end]] of segments.entries()) {
			expect(end, key).toBeGreaterThan(start);
			if (i > 0) expect(start, key).toBeGreaterThanOrEqual(segments[i - 1]?.[2] ?? 0);
		}
	}
});
