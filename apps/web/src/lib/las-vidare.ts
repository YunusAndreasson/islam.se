/**
 * »Läs vidare« under an answer: three picture cards, always three. Essays chosen by hand
 * come first (`essays` in data/svar/), then the fördjupningar that cover the question.
 *
 * Search brings readers to an answer and that is where they stopped: 1 217 clicks to
 * answers against 14 to all essays in the 28 days to 2026-12-20, and 54 of the 70 answers
 * offered no essay at all.
 *
 * Never matched by words: word overlap is what sets the wrong essay beside a question on
 * violence or loss. Kept free of `astro:content` so the choice can be tested.
 */

/** Fördjupningar chosen by hand where the reverse of their own `related` lists says the
 *  wrong thing: that list knows the subject is touched, not what stands well under it. */
const FORDJUPNING_VAL: ReadonlyMap<string, readonly string[]> = new Map([
	["vad-ar-ghusl", ["tvagning", "konvertering", "muslimsk-begravning"]],
	["far-muslimer-roka", ["halal"]],
	["far-muslimer-ha-hund", ["halal"]],
	["vad-betyder-bismillah", ["uttryck", "koranen"]],
	["aktenskap-i-islam", ["skilsmassa", "konvertering"]],
	["islams-syn-pa-kvinnan", ["aktenskap"]],
	["vad-sager-islam-om-hedersmord", ["sharia"]],
	["vad-ar-en-kadi", ["sharia"]],
	["sunni-och-shia", ["sunni-och-shia", "kalifatet", "islamiskt-nyar"]],
	["jesus-i-islam", ["koranen"]],
	["sa-ber-man-steg-for-steg", ["tvagning"]],
	["vad-sager-islam-om-abort", ["abort", "sharia"]],
	["vad-sager-islam-om-kvinnlig-omskarelse", ["sharia"]],
	["manlig-omskarelse-i-islam", ["islam-i-sverige", "sharia"]],
	["koranen-och-embryologi", ["koranen"]],
]);

export const LAS_VIDARE_ANTAL = 3;

interface Fordjupning {
	id: string;
	/** The answers it names, nearest first. */
	related: readonly string[];
}

/** The fördjupningar that name this answer, the one that ranks it highest first. */
function covering(id: string, fordjupningar: readonly Fordjupning[]): string[] {
	return fordjupningar
		.map((f) => ({ id: f.id, rank: f.related.indexOf(id) }))
		.filter((f) => f.rank !== -1)
		.sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id, "sv"))
		.map((f) => f.id);
}

/** What stands under one answer, in order. `pictured` are the fördjupningar that have a
 *  photograph; `shown` the essay or fördjupning whose photograph already tops the page. */
export function lasVidare(
	answer: { id: string; essays: readonly string[] },
	fordjupningar: readonly Fordjupning[],
	{ pictured, shown }: { pictured: ReadonlySet<string>; shown?: string | undefined },
): { essays: string[]; fordjupningar: string[] } {
	const essays = answer.essays.filter((slug) => slug !== shown).slice(0, LAS_VIDARE_ANTAL);
	const rest = (FORDJUPNING_VAL.get(answer.id) ?? covering(answer.id, fordjupningar))
		.filter((id) => pictured.has(id) && id !== shown)
		.slice(0, LAS_VIDARE_ANTAL - essays.length);
	return { essays, fordjupningar: rest };
}
