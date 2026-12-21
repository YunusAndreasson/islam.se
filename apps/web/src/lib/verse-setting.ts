import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type SetToken, setVerse, wordCount } from "./arabic";

/**
 * Where each ayah of a quoted range ends. quran-verses.json joins a range into one text;
 * the word counts per ayah are in the QUL export the recitation was cut from, and
 * `sync-verses` has already held the two against each other. Build-time only. Resolved
 * from cwd (apps/web), as lib/og.ts does: import.meta.url points into the bundle.
 */
let counts: Record<string, { segments: [number, number, number][] }> | undefined;

function wordsInAyah(key: string): number {
	counts ??= JSON.parse(
		readFileSync(join(process.cwd(), "scripts/data/qul-alnufais-segments.json"), "utf8"),
	) as NonNullable<typeof counts>;
	const ayah = counts[key];
	if (!ayah) throw new Error(`No word count for ${key} in the QUL export.`);
	return Math.max(...ayah.segments.map(([word]) => word));
}

/** The tokens of a verse key (»2:255«, »112:1-4«), its ayahs closed by their roundels. */
export function verseTokens(key: string, text: string): SetToken[] {
	const [surah, ayahs = ""] = key.split(":");
	const [from = 0, to = from] = ayahs.split("-").map(Number);
	const perAyah =
		to > from
			? Array.from({ length: to - from + 1 }, (_, i) => wordsInAyah(`${surah}:${from + i}`))
			: [wordCount(text)];
	return setVerse(text, from, perAyah);
}
