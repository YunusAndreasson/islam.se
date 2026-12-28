import { type Amne, amnenWithEssays } from "./amnen";
import type { Article } from "./articles";
import { requireBySlug } from "./content-refs";
import { MS_PER_DAY } from "./daily";
import { stockholmNoon } from "./markesdagar";

// WHAT /essaer/ PUTS FORWARD, picked by hand. The front page shows what is new; this page
// shows what is worth reading, so nothing here is ranked by date. Every slug is checked
// at build time and in urval.test.ts: it exists, has a cover and stands in one set only.

/** One day's opening: a lead and three cards, from four different ämnen. The four were
 *  chosen to be seen together, so their pictures differ in subject, distance and colour. */
interface Urval {
	lead: string;
	cards: readonly [string, string, string];
}

export const DAGENS_URVAL: readonly Urval[] = [
	{
		lead: "spegeln-som-blev-fonster",
		cards: ["eld-mot-en-rost", "traden-hade-andakt", "langtan-heter-angest"],
	},
	{
		lead: "nar-natten-inte-faller",
		cards: ["tid-till-salu", "sibawayhs-brytning", "goliat-var-ocksa-ett-barn"],
	},
	{
		lead: "det-han-letade-efter",
		cards: ["ater-ni-var-for-sig", "skogen-ar-inte-min-kyrka", "kaffet-infor-ratta"],
	},
	{
		lead: "andra-manniskor-med-maskiner",
		cards: ["solen-morknar-for-ingen", "kompassnalens-moske", "guds-vagar"],
	},
	{
		lead: "resenaren-som-sitter-still",
		cards: ["bergen-som-vagrade", "nattbonens-ansikte", "lagen-ingen-skrev"],
	},
	{
		lead: "forsta-dagen-i-shawwal",
		cards: ["samma-stjarnhimmel", "den-starkaste-tjanaren", "guden-som-bokfor"],
	},
	{
		lead: "silvertarnans-hijra",
		cards: ["rosten-over-taken", "forlatelsens-pris", "tyst-teologi"],
	},
];

/** Each ämne's own order. The first essay not already in the day's opening leads the
 *  section and the next three are its cards, so a list needs one more than the four it
 *  shows. The front page's newest stand last or not at all. */
export const AMNE_URVAL: Record<Amne["slug"], readonly string[]> = {
	skapelsen: [
		"solen-morknar-for-ingen",
		"miman-tystnar",
		"silvertarnans-hijra",
		"plantan-vid-stunden",
		"kottet-och-tecknet",
	],
	skriften: [
		"eld-mot-en-rost",
		"tyst-teologi",
		"bergen-som-vagrade",
		"poesins-kapitulation",
		"sibawayhs-brytning",
	],
	sjalen: [
		"forlatelsens-pris",
		"somnens-lilla-dod",
		"passionens-klangvaxt",
		"langtan-heter-angest",
		"nattbonens-ansikte",
	],
	rattvisa: [
		"vittnesmal-utan-vittne",
		"om-dessa-ord-nar-er",
		"ingen-flyende-forfoljs",
		"kaffet-infor-ratta",
		"rattigheterna-utan-grund",
	],
	samhalle: [
		"vid-samma-bord",
		"spegeln-som-blev-fonster",
		"goliat-var-ocksa-ett-barn",
		"rosten-over-taken",
		"forsta-dagen-i-shawwal",
	],
	sokandet: [
		"guds-vagar",
		"resenaren-som-sitter-still",
		"guden-som-gick-sonder",
		"det-han-letade-efter",
		"strindbergs-enda-steg",
	],
	norden: ["odins-blinda-flack", "vikingarna-hade-inte-angest", "stillheten-fore-slutet"],
};

/** Which set a moment belongs to, by the calendar date in Stockholm. The site is rebuilt
 *  every night (01:30), so the build's own clock turns the page. The week number is added
 *  so that a set is not tied to a weekday: someone who reads every Sunday would otherwise
 *  meet the same four essays each time. */
export function urvalIndex(now: Date): number {
	const day = Math.floor(stockholmNoon(now).getTime() / MS_PER_DAY);
	return (day + Math.floor(day / 7)) % DAGENS_URVAL.length;
}

export interface AmneSektion {
	amne: Amne;
	/** Missing in an ämne too small for a lead and a row: it shows its essays as equals. */
	lead?: Article;
	cards: Article[];
}

/** The pictures of /essaer/ for one day: the opening, then each ämne. No essay twice. */
export function essaerUrval(
	articles: readonly Article[],
	now: Date,
): { lead: Article; cards: Article[]; amnen: AmneSektion[] } {
	const bySlug = new Map(articles.map((a) => [a.slug, a]));
	const pick = (slugs: readonly string[], field: string): Article[] =>
		requireBySlug(bySlug, slugs, {
			sourceFile: "src/lib/urval.ts",
			field,
			dataDir: "data/articles/",
		});

	const dagens = DAGENS_URVAL[urvalIndex(now)] as Urval;
	const [lead, ...cards] = pick([dagens.lead, ...dagens.cards], "DAGENS_URVAL") as [
		Article,
		...Article[],
	];
	const shown = new Set([lead, ...cards]);

	const amnen = amnenWithEssays([...articles]).map(({ amne, essays }): AmneSektion => {
		// After the picked ones, any other essay with a cover, so that a section stays full
		// when a pick is withdrawn. A newly published essay needs no entry here to be found:
		// it is on the front page, on its ämne's page and first under »Alla essäer«.
		const picked = pick(AMNE_URVAL[amne.slug] ?? [], `AMNE_URVAL.${amne.slug}`);
		const pictured = essays.filter((a) => a.heroImage);
		const queue = [...new Set([...picked, ...pictured])].filter((a) => !shown.has(a));
		const [first, ...rest] = queue;
		return first && rest.length >= 3
			? { amne, lead: first, cards: rest.slice(0, 3) }
			: { amne, cards: queue.slice(0, 3) };
	});

	return { lead, cards, amnen };
}
