import type { PublishedEssay } from "@islam-se/orchestrator";
import { plainText } from "./anchor.ts";

/**
 * What a new essay shares with the published ones, counted by code. It is a note to the
 * owner and never a reason to stop: collisions are theirs to judge (2026-10).
 */

/** Names as the essays spell them; the sort of thing that turns into a habit unnoticed. */
const VOICES: Record<string, RegExp> = {
	"Ibn Taymiyya": /Ibn Taymiyya/i,
	"Ibn al-Qayyim": /Ibn (?:al-)?Qayyim/i,
	"Ibn Kathīr": /Ibn Kath[iī]r/i,
	al_Ghazali: /al-Ghaz[aā]l[iī]/i,
	Strindberg: /Strindberg/i,
	Söderberg: /Hjalmar Söderberg|Doktor Glas/i,
	Boye: /Karin Boye|Kallocain/i,
	Linné: /Linné/i,
};

/** The essay's own prose without notes, headings or fences, as words. */
function prose(markdown: string): { paragraphs: string[]; words: string[] } {
	const body =
		markdown
			.replace(/^---\n[\s\S]*?\n---\n/, "")
			.replace(/```[\s\S]*?```/g, "")
			.split(/^\[\^[^\]]+\]:/m)[0] ?? "";
	const paragraphs = body
		.split(/\n\s*\n/)
		.map((p) => p.trim())
		.filter((p) => p && !/^(#|>|---|!\[)/.test(p))
		.map((p) => plainText(p).text.trim());
	return {
		paragraphs,
		words:
			paragraphs
				.join(" ")
				.toLowerCase()
				.match(/\p{L}+/gu) ?? [],
	};
}

/** Runs of `n` words the text shares with an earlier essay, longest first. */
export function sharedPhrases(
	text: string,
	essays: PublishedEssay[],
	n = 7,
): Array<{ phrase: string; slug: string }> {
	const own = prose(text).words;
	const starts = new Map<string, number>();
	for (let i = 0; i + n <= own.length; i++) starts.set(own.slice(i, i + n).join(" "), i);
	const found: Array<{ phrase: string; slug: string; length: number }> = [];
	for (const essay of essays) {
		const words = prose(essay.text).words;
		for (let i = 0; i + n <= words.length; i++) {
			const at = starts.get(words.slice(i, i + n).join(" "));
			if (at === undefined) continue;
			let length = n;
			while (own[at + length] && own[at + length] === words[i + length]) length++;
			found.push({ phrase: own.slice(at, at + length).join(" "), slug: essay.slug, length });
			i += length - 1;
		}
	}
	return found.sort((a, b) => b.length - a.length).map(({ phrase, slug }) => ({ phrase, slug }));
}

/** How a paragraph begins, in kinds the eye notices when two essays in a row share one. */
export function openingKind(markdown: string): string {
	const first = prose(markdown).paragraphs[0] ?? "";
	const sentence = first.split(/(?<=[.!?])\s/)[0] ?? "";
	if (/\?$/.test(sentence)) return "a question";
	if (/^["”»]/.test(sentence)) return "a quotation";
	if (/^(?:Den |På |I |Natten |En )?.{0,40}\b(?:1[0-9]{3}|20[0-9]{2})\b/.test(sentence))
		return "a dated scene";
	if (/^\d|\b(?:procent|miljoner|kronor)\b/.test(sentence)) return "a figure";
	if (/\b(?:man|kvinna|pojke|flicka|dotter|son|far|mor)\b/i.test(sentence))
		return "an unnamed person";
	return "other";
}

export function overlapNotes(text: string, essays: PublishedEssay[]): string[] {
	const notes: string[] = [];
	const recent = [...essays]
		.map((e) => ({ e, at: /^publishedAt:\s*"?([^"\n]+)/m.exec(e.text.slice(0, 2000))?.[1] ?? "" }))
		.sort((a, b) => b.at.localeCompare(a.at))
		.map(({ e }) => e);
	const kind = openingKind(text);
	const same = recent.slice(0, 5).filter((e) => openingKind(e.text) === kind);
	if (kind !== "other" && same.length >= 2)
		notes.push(
			`Opens on ${kind}, like ${same.length} of the last five essays (${same.map((e) => e.slug).join(", ")}).`,
		);
	for (const [name, re] of Object.entries(VOICES)) {
		if (!re.test(text)) continue;
		const n = essays.filter((e) => re.test(e.text)).length;
		if (n >= 6)
			notes.push(
				`${name.replace("_", "-")} is in this essay and in ${n} of ${essays.length} earlier ones.`,
			);
	}
	for (const { phrase, slug } of sharedPhrases(text, essays).slice(0, 5))
		notes.push(`Shares »${phrase}« with ${slug}.`);
	return notes;
}
