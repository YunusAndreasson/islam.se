import { getCollection } from "astro:content";
import { memoize } from "./cache";

// The corpus cites the Quran in a uniform footnote form — "Koranen, <surah> N:N"
// (a few use "sura <surah> N:N"). This parser derives an essay→verse index from
// the footnote definitions alone: pure derivation from content already in the
// essays, no authored link data (plan §11, citation index).
const QURAN_FOOTNOTE = /\[\^[^\]]+\]:\s*(?:Koranen,\s*|sura\s+)[^0-9\n]*?(\d{1,3}):(\d{1,3})/g;

async function build(): Promise<Map<string, string[]>> {
	const entries = await getCollection("articles");
	const map = new Map<string, string[]>();

	for (const entry of entries) {
		const body = entry.body ?? "";
		const seen = new Set<string>(); // count each verse at most once per essay
		for (const m of body.matchAll(QURAN_FOOTNOTE)) {
			const key = `${m[1]}:${m[2]}`;
			if (seen.has(key)) continue;
			seen.add(key);
			const arr = map.get(key) ?? [];
			arr.push(entry.id);
			map.set(key, arr);
		}
	}

	return map;
}

const getCitationIndex = memoize(build);

/**
 * Inverse of the citation index: each essay slug → the set of ayah keys it cites
 * in its footnotes. Lets the related-essay scorer treat a shared Quran citation
 * as a thematic link, derived purely from the essays' own footnotes.
 */
export async function getVersesByEssay(): Promise<Map<string, Set<string>>> {
	const index = await getCitationIndex();
	const byEssay = new Map<string, Set<string>>();
	for (const [ayahKey, citers] of index) {
		for (const slug of citers) {
			const set = byEssay.get(slug) ?? new Set<string>();
			set.add(ayahKey);
			byEssay.set(slug, set);
		}
	}
	return byEssay;
}
