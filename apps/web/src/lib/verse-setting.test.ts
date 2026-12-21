import { fileURLToPath } from "node:url";
import { expect, test, vi } from "vitest";
import versesJson from "../data/quran-verses.json";
import { verseTokens } from "./verse-setting";

// The module reads from apps/web, where the build runs; the suite also runs from the repo root.
vi.spyOn(process, "cwd").mockReturnValue(fileURLToPath(new URL("../../", import.meta.url)));

const verses = versesJson as Record<string, { textArabic: string }>;

test("every synced verse closes each ayah with its own number", () => {
	for (const [key, { textArabic }] of Object.entries(verses)) {
		const tokens = verseTokens(key, textArabic);
		const [from = 0, to = from] = (key.split(":")[1] ?? "").split("-").map(Number);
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
			if (i > 0 && t.word === null && !t.ayahEnd) expect(tokens[i - 1]?.after, key).toBe("");
		}
	}
});
