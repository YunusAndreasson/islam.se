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
	// The questions of 2026-12-26.
	["kan-en-ai-fa-en-sjal", ["sjalen", "artificiell-intelligens"]],
	["kan-en-maskin-tanka", ["sjalen", "artificiell-intelligens"]],
	["far-man-prata-med-en-ai-kopia-av-en-dod", ["doden", "artificiell-intelligens"]],
	["vad-ar-singulariteten", ["artificiell-intelligens", "sjalen"]],
	["vem-bar-skulden-nar-en-sjalvkorande-bil-krockar", ["artificiell-intelligens", "sharia"]],
	["far-en-maskin-avgora-vem-som-ska-do", ["artificiell-intelligens", "sharia"]],
	["far-manniskan-forsoka-leva-for-evigt", ["doden", "sjalen"]],
	["far-man-andra-ett-barns-gener", ["evolutionen", "sjalen"]],
	["far-man-offra-en-for-att-radda-flera", ["sharia", "artificiell-intelligens"]],
	["far-en-anka-bli-gravid-med-frysta-embryon", ["aktenskap", "doden"]],
	["far-muslimer-donera-organ", ["doden", "sjalen"]],
	["far-muslimer-ata-odlat-kott", ["halal", "klimat-och-miljo"]],
	["hur-ber-man-i-rymden", ["rymden", "tvagning"]],
	["finns-det-liv-pa-andra-planeter", ["rymden", "evolutionen"]],
	["lever-vi-i-en-simulering", ["rymden", "sjalen"]],
	["varfor-later-gud-oskyldiga-lida", ["doden", "sjalen"]],
	["kan-man-vara-god-utan-gud", ["evolutionen", "sjalen"]],
	["tror-muslimer-pa-evolutionen", ["evolutionen", "rymden"]],
	["vad-ar-vi-skyldiga-dem-som-inte-ar-fodda", ["klimat-och-miljo", "pengar"]],
	["har-man-ratt-till-privatliv", ["sharia", "artificiell-intelligens"]],
	["ar-man-ansvarig-for-sina-tankar", ["sjalen", "artificiell-intelligens"]],
	["hur-vet-man-om-en-nyhet-ar-sann", ["artificiell-intelligens", "muhammed"]],
	["varfor-ar-det-svart-att-lagga-ifran-sig-mobilen", ["artificiell-intelligens", "sjalen"]],
	["kan-man-be-fem-ganger-om-dagen-och-anda-forlora-allt", ["pengar", "doden"]],
	["ar-bitcoin-haram", ["pengar", "sharia"]],
	["kan-ett-dna-test-avgora-vem-som-ar-pappa", ["aktenskap", "sharia"]],
	["kan-man-aga-vatten", ["klimat-och-miljo", "pengar"]],
	["har-djur-rattigheter", ["klimat-och-miljo", "halal"]],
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
	["hur-manga-muslimer-i-sverige", ["islam-i-sverige", "moske"]],
	["hur-manga-muslimer-finns-i-varlden", ["muhammed", "koranen"]],
	["hur-ber-man-eidbonen", ["ramadan", "moske"]],
	["vilka-hogtider-firar-muslimer", ["ramadan", "islamiskt-nyar"]],
	["far-muslimer-ata-vildsvin", ["griskott", "halal"]],
	["ar-gelatin-haram", ["griskott", "halal"]],
	["ar-mcdonalds-max-och-burger-king-halal", ["halal", "griskott"]],
	["ar-svensk-kyckling-halal", ["halal", "griskott"]],
	["ar-boneutrop-tillatet-i-sverige", ["moske", "islam-i-sverige"]],
	["nar-ar-fredagsbonen", ["moske", "tvagning"]],
	["hur-manga-ganger-om-dagen-ber-muslimer", ["tvagning"]],
	["far-muslimer-fira-jul-och-fodelsedagar", ["islamiskt-nyar"]],
	["firar-muslimer-nyar", ["islamiskt-nyar", "ramadan"]],
	["skillnad-islam-och-islamism", ["sharia", "kalifatet"]],
	["far-muslimer-ha-tatueringar", ["tvagning", "konvertering"]],
	["hur-gar-en-muslimsk-begravning-till", ["muslimsk-begravning"]],
	["vilka-ar-guds-99-namn", ["koranen"]],
	["muslimska-namn-som-passar-i-sverige", ["muhammed"]],
	["far-muslimer-ata-skaldjur", ["halal"]],
	["vad-ar-iftar-och-suhur", ["ramadan"]],
	["dua-for-prov-resa-och-sjukdom", ["uttryck"]],
	["vad-far-muslimer-inte-ata", ["halal", "griskott"]],
	["ar-snus-haram", ["halal"]],
	["skillnad-halal-och-kosher", ["halal", "griskott"]],
	["hur-manga-sidor-och-suror-har-koranen", ["koranen"]],
	["hur-skapades-varlden-enligt-islam", ["koranen"]],
	["ar-det-haram-att-spela", ["sharia"]],
	["koranen-pa-svenska", ["koranen"]],
	["ar-aktier-haram", ["sharia", "halal"]],
	["likheter-islam-kristendom-judendom", ["koranen"]],
	["vad-svarar-man-pa-salam-aleikum", ["uttryck"]],
	["far-muslimer-ha-katt", ["tvagning"]],
	["vad-gor-en-imam", ["moske", "islam-i-sverige"]],
	["vad-betyder-haram", ["halal", "sharia"]],
	["nar-och-hur-dog-profeten-muhammed", ["muhammed", "doden"]],
	["nar-skrevs-koranen", ["koranen"]],
	["vilket-ar-ar-det-enligt-islam", ["islamiskt-nyar"]],
	["nar-och-hur-uppstod-islam", ["muhammed"]],
	["vad-betyder-wallah", ["uttryck"]],
	["vad-hette-muhammeds-familj", ["muhammed"]],
	["vad-ar-en-minaret", ["moske"]],
	["vad-ar-laylat-al-qadr", ["ramadan"]],
	["vad-ar-tarawih", ["ramadan"]],
	["vad-ar-umra", ["kaba"]],
	["vad-betyder-drommar-i-islam", ["doden"]],
	["vad-ar-djinner", ["koranen"]],
	["vilket-hall-ar-mecka", ["kaba", "bonen"]],
	["adam-och-eva-i-islam", ["koranen"]],
	["vad-ar-zamzam", ["kaba"]],
	["far-man-be-med-nagellack", ["tvagning"]],
	["ar-det-haram-att-farga-haret", ["tvagning"]],
	["far-muslimska-man-bara-guld", ["aktenskap"]],
	["varfor-har-muslimska-man-skagg", ["muhammed"]],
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
