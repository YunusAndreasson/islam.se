import type { CollectionEntry } from "astro:content";
import { FAKTA_CLUSTERS, FAKTA_SLUGS } from "./fakta";
import { leadSentences, swedishQuotes } from "./format";

type SvarEntry = CollectionEntry<"svar">;

export interface SvarSeoMetadata {
	title: string;
	description: string;
}

// GSC, 1–28 August 2026: these pages already rank on page one but their generic
// question titles fail to echo the wording that earns most impressions. Keep the
// editorial H1/headline intact; this map is only the concise search-result promise.
//
// vad-ar-kaba had an entry here (»Kaba – helgedomen i Mecka«) until 2026-09-24. It chased
// »helgedom i mecka«, 1 030 impressions and 0 clicks in 90 days — a crossword clue, not a
// question: the searcher wants the four letters, and the result page gives them. The page
// now carries its own question title and question-shaped H2s for the real queries.
const SVAR_SEO_OVERRIDES = new Map<string, SvarSeoMetadata>([
	// GSC, 5 August–2 November 2026: 15 471 impressions, 13 clicks (0,1 %) at position
	// 7–9; the title above (2026-08-31) left the rate where it was. The old description
	// listed all five, which is the whole answer to »islams fem pelare«, so the result
	// page was enough – the halalslakt lesson. This one says what the page covers and withholds the
	// list (reworded 2026-12-23, same promise); the list itself now opens the first section, where a snippet can take it.
	[
		"islams-fem-pelare",
		{
			title: "Vilka är islams fem pelare?",
			description:
				"Fem plikter bär upp livet som muslim. Här står vilka de är, vad var och en innebär i vardagen, vem den gäller och vad som händer om man struntar i dem.",
		},
	],
	[
		"vad-ar-hajj",
		{
			title: "Hajj – islams vallfärd till Mecka",
			description:
				"Hajj är vallfärden till Mecka och islams femte pelare. Här står vem som måste resa, vad man gör där dag för dag och hur hajj skiljer sig från umra.",
		},
	],
	// GSC, 17–23 September 2026: the searches are »hur många fruar…«, not »får…«.
	// Where the wording matched (»…får muslimer ha«) the page converted 10,5 %; the
	// »…får en muslimsk man ha« variant, 4 964 impressions, only 1,4–4,6 %. The
	// description is kept as it was: it names the number and withholds the condition.
	[
		"far-muslimska-man-ha-flera-fruar",
		{
			title: "Hur många fruar får en muslimsk man ha?",
			description:
				"Högst fyra, och bara om han klarar ett krav som står i samma vers i Koranen. Så förklarar de lärda kravet, och så ser svensk lag på månggifte.",
		},
	],
	// GSC, 27 August–23 September 2026: »får muslimer dricka alkohol« converts 1 % at
	// position 1,8 against a title that asks »varför« instead.
	[
		"far-muslimer-dricka-alkohol",
		{
			title: "Får muslimer dricka alkohol?",
			description:
				"Koranen förbjöd rusdrycker i tre steg. Här står vad de tre verserna säger, om en muslim får sälja eller servera vin och vad som gäller för alkoholfri öl.",
		},
	],
	// GSC, 27 August–23 September 2026: »vad är halal slakt« converts 0,8 % at position
	// 1,7. The old description was the whole answer, definition and law both, so the
	// result page was enough. This one keeps the law question and leaves it open.
	[
		"vad-ar-halalslakt",
		{
			title: "Vad är halalslakt?",
			description:
				"Så går halalslakt till, från Guds namn till snittet över halsen. Här står också vad svensk lag kräver och varför de lärda är oense om bedövning.",
		},
	],
]);

export function svarSeoMetadata(id: string, fallback: SvarSeoMetadata): SvarSeoMetadata {
	return SVAR_SEO_OVERRIDES.get(id) ?? fallback;
}

/** A themed section of the Q&A corpus, rendered on the Fakta hub
 *  (`/vad-ar-islam/`). The answer `.md` files carry no category field and the
 *  grouping is editorial, so the taxonomy lives here, next to the page that
 *  renders it. `ids` is the curated within-section order (not alphabetical) so
 *  each section reads pedagogically. */
export interface SvarCategory {
	/** Stable anchor + aria id. */
	slug: string;
	name: string;
	/** Short one-word label for the category pill nav (the full `name` heads the
	 *  section). Uppercased by the `.label` style, like Essäer's filter chips. */
	short?: string;
	/** One-sentence framing shown under the section heading. */
	intro: string;
	/** A THEME of the edited half carries pictures; a category without them is reference and
	 *  stands in the index alone. `lead` opens the theme, `cards` stand under it, each with
	 *  its photograph (SVAR_BILD), and `form` is how they are laid out, so that no theme is
	 *  built like the one before it (FrageTema.astro). */
	lead?: string;
	cards?: readonly string[];
	form?: "ledare" | "halvor" | "bredbild" | "spegel";
	ids: string[];
}

// THE THEMES COME FIRST (2026-12-26): five groups of questions that a person in Sweden,
// religious or not, could want to put to islam: about machines, the universe, the body,
// power and doubt. Until then the page opened on pork, hijab and death and told every
// visitor that islam is a set of customs to be explained. Those answers are all here still,
// at the same addresses, in the reference categories after the themes: belief → sources →
// practice → daily life → society → concepts → comparative → history.
// The cornerstone Five Pillars and six Articles of Faith are NOT listed here: they live in
// the image-led FAKTA hub (lib/fakta.ts) and `groupSvar` filters them out, so the two
// sections never duplicate each other. Every other /svar/ id appears in exactly one
// category; an answer in none falls into a trailing »Övriga frågor«, so it cannot vanish.
export const SVAR_CATEGORIES: SvarCategory[] = [
	{
		slug: "universum-och-naturen",
		name: "Universum och naturen",
		short: "Universum",
		intro: "Om stjärnorna, livets ursprung och allt annat som lever här.",
		lead: "lever-vi-i-en-simulering",
		cards: [
			"finns-det-liv-pa-andra-planeter",
			"tror-muslimer-pa-evolutionen",
			"har-djur-rattigheter",
		],
		form: "bredbild",
		ids: [
			"lever-vi-i-en-simulering",
			"finns-det-liv-pa-andra-planeter",
			"tror-muslimer-pa-evolutionen",
			"har-djur-rattigheter",
			"hur-ber-man-i-rymden",
			"islam-och-big-bang",
			"hur-skapades-varlden-enligt-islam",
			"adam-och-eva-i-islam",
		],
	},
	{
		slug: "kropp-och-liv",
		name: "Kropp och liv",
		short: "Kroppen",
		intro: "Vad man får göra med sin kropp, med sina gener och med tiden man har fått.",
		lead: "kan-ett-dna-test-avgora-vem-som-ar-pappa",
		cards: [
			"far-man-andra-ett-barns-gener",
			"far-muslimer-donera-organ",
			"far-manniskan-forsoka-leva-for-evigt",
			"far-muslimer-ata-odlat-kott",
		],
		form: "halvor",
		ids: [
			"kan-ett-dna-test-avgora-vem-som-ar-pappa",
			"far-man-andra-ett-barns-gener",
			"far-muslimer-donera-organ",
			"far-manniskan-forsoka-leva-for-evigt",
			"far-muslimer-ata-odlat-kott",
			"far-en-anka-bli-gravid-med-frysta-embryon",
			"vad-sager-islam-om-abort",
			"koranen-och-embryologi",
			"vad-betyder-drommar-i-islam",
		],
	},
	{
		slug: "maskiner-och-manniskor",
		name: "Maskiner och människor",
		short: "Maskiner",
		intro: "Vad en människa är, när maskiner kan tala, köra bil och döma.",
		lead: "kan-en-maskin-tanka",
		cards: [
			"far-man-prata-med-en-ai-kopia-av-en-dod",
			"vad-ar-singulariteten",
			"far-en-maskin-avgora-vem-som-ska-do",
		],
		form: "ledare",
		ids: [
			"kan-en-maskin-tanka",
			"far-man-prata-med-en-ai-kopia-av-en-dod",
			"vad-ar-singulariteten",
			"far-en-maskin-avgora-vem-som-ska-do",
			"kan-en-ai-fa-en-sjal",
			"vem-bar-skulden-nar-en-sjalvkorande-bil-krockar",
		],
	},
	{
		slug: "pengar-makt-och-ansvar",
		name: "Pengar, makt och ansvar",
		short: "Samhället",
		intro: "Vad vi är skyldiga varandra, också dem som vi aldrig möter.",
		lead: "vad-ar-vi-skyldiga-dem-som-inte-ar-fodda",
		cards: [
			"har-man-ratt-till-privatliv",
			"hur-vet-man-om-en-nyhet-ar-sann",
			"varfor-ar-det-svart-att-lagga-ifran-sig-mobilen",
		],
		form: "spegel",
		ids: [
			"vad-ar-vi-skyldiga-dem-som-inte-ar-fodda",
			"har-man-ratt-till-privatliv",
			"hur-vet-man-om-en-nyhet-ar-sann",
			"varfor-ar-det-svart-att-lagga-ifran-sig-mobilen",
			"kan-man-aga-vatten",
			"ar-bitcoin-haram",
			"ar-aktier-haram",
			"ar-det-haram-att-ta-lan",
		],
	},
	{
		slug: "tro-och-tvivel",
		name: "Tro och tvivel",
		short: "Tvivel",
		intro: "Frågor som både troende och andra kan ligga vakna med.",
		lead: "varfor-later-gud-oskyldiga-lida",
		cards: [
			"kan-man-vara-god-utan-gud",
			"finns-bevis-for-gud",
			"vad-sager-islam-om-livet-efter-doden",
		],
		form: "ledare",
		ids: [
			"varfor-later-gud-oskyldiga-lida",
			"kan-man-vara-god-utan-gud",
			"finns-bevis-for-gud",
			"vad-sager-islam-om-livet-efter-doden",
			"varfor-skapade-gud-manniskan",
			"ar-man-ansvarig-for-sina-tankar",
			"kan-man-be-fem-ganger-om-dagen-och-anda-forlora-allt",
			"far-man-offra-en-for-att-radda-flera",
		],
	},
	{
		slug: "tron",
		name: "Tro och tänkande",
		short: "Tro",
		intro: "Guds enhet (tawhid) och Guds namn, tro och handling, djinner.",
		ids: ["vad-ar-tawhid", "vilka-ar-guds-99-namn", "vad-ar-djinner", "tro-och-handling-i-islam"],
	},
	{
		slug: "koranen-och-profeten",
		name: "Koranen och profeten Muhammed",
		short: "Koranen",
		intro:
			"Var uppenbarelsen kommer ifrån, hur profetens liv såg ut och vad hans exempel (sunna) betyder.",
		ids: [
			"vad-ar-koranen",
			"nar-skrevs-koranen",
			"koranen-pa-svenska",
			"hur-manga-sidor-och-suror-har-koranen",
			"vad-betyder-al-fatiha",
			"ayat-al-kursi-pa-svenska",
			"forsta-uppenbarelsen",
			"skrev-muhammed-koranen",
			"vad-ar-sunna",
			"vad-hette-muhammeds-familj",
			"nar-och-hur-dog-profeten-muhammed",
			"vilka-profeter-finns-i-islam",
		],
	},
	{
		slug: "pelarna-och-dyrkan",
		name: "Dyrkan i praktiken",
		short: "Dyrkan",
		intro: "Att bli muslim, rening och bön, moskén, fastan och högtiderna.",
		ids: [
			"hur-blir-man-muslim",
			"hur-manga-ganger-om-dagen-ber-muslimer",
			"vilket-hall-ar-mecka",
			"dua-for-prov-resa-och-sjukdom",
			"tvagning-wudu",
			"far-man-be-med-nagellack",
			"vad-ar-ghusl",
			"nar-ar-fredagsbonen",
			"vad-ar-en-moske",
			"vad-ar-en-minaret",
			"vad-gor-en-imam",
			"vad-ar-iftar-och-suhur",
			"vad-ar-tarawih",
			"vad-ar-laylat-al-qadr",
			"vad-bryter-fastan",
			"vilka-behover-inte-fasta",
			"maste-gravida-fasta",
			"hur-mycket-ar-zakat-al-fitr",
			"vilka-hogtider-firar-muslimer",
			"eid-al-fitr-och-eid-al-adha",
			"hur-ber-man-eidbonen",
			"vad-sager-man-under-ramadan-och-eid",
			"vad-ar-kaba",
			"vad-ar-umra",
			"vad-ar-zamzam",
			"vilka-ar-islams-heliga-platser",
		],
	},
	{
		slug: "mat-och-vardag",
		name: "Mat, vardag och kultur",
		short: "Mat",
		intro:
			"Vad som är tillåtet och förbjudet (halal och haram) i mat och vardag, och skillnaden mellan sedvänja och religiösa regler.",
		ids: [
			"varfor-ater-muslimer-inte-griskott",
			"vad-far-muslimer-inte-ata",
			"ar-gelatin-haram",
			"vad-ar-halalslakt",
			"vad-betyder-halal",
			"vad-betyder-haram",
			"skillnad-halal-och-kosher",
			"ar-mcdonalds-max-och-burger-king-halal",
			"ar-svensk-kyckling-halal",
			"far-muslimer-ata-vildsvin",
			"far-muslimer-ata-skaldjur",
			"far-muslimer-dricka-alkohol",
			"ar-vinager-halal",
			"far-muslimer-roka",
			"ar-snus-haram",
			"ar-det-haram-att-spela",
			"far-muslimer-ha-tatueringar",
			"ar-det-haram-att-farga-haret",
			"ar-musik-haram",
			"far-muslimer-ha-hund",
			"far-muslimer-ha-katt",
			"far-muslimer-fira-jul-och-fodelsedagar",
			"firar-muslimer-nyar",
			"vilket-ar-ar-det-enligt-islam",
			"vad-svarar-man-pa-salam-aleikum",
			"vad-betyder-alhamdulillah",
			"vad-betyder-inshallah",
			"vad-betyder-mashallah",
			"vad-betyder-bismillah",
			"vad-betyder-wallah",
			"vad-sager-islam-om-vidskepelse",
			"islams-symboler",
		],
	},
	{
		slug: "familj-och-samhalle",
		name: "Familj och samhälle",
		short: "Familj",
		intro: "Om äktenskap, kvinnans ställning, klädsel, begravning och muslimer i Sverige.",
		ids: [
			"aktenskap-i-islam",
			"hur-gar-ett-muslimskt-brollop-till",
			"far-muslimer-gifta-sig-med-kristna",
			"far-muslimska-man-ha-flera-fruar",
			"muslimska-namn-som-passar-i-sverige",
			"islams-syn-pa-kvinnan",
			"vad-ar-hijab",
			"skillnad-niqab-burka-hijab",
			"varfor-har-muslimska-man-skagg",
			"far-muslimska-man-bara-guld",
			"manlig-omskarelse-i-islam",
			"vad-sager-islam-om-kvinnlig-omskarelse",
			"vad-sager-islam-om-hedersmord",
			"fyra-vittnen-och-valdtakt",
			"hur-gar-en-muslimsk-begravning-till",
			"hur-manga-muslimer-i-sverige",
			"hur-manga-muslimer-finns-i-varlden",
			"ar-boneutrop-tillatet-i-sverige",
		],
	},
	{
		slug: "begrepp-och-inriktningar",
		name: "Begrepp och inriktningar",
		short: "Begrepp",
		intro:
			"Vad betyder sharia, jihad och sufism? Vad skiljer sunni från shia och islam från islamism?",
		// The kadi, sharia's judge, joined from the trailing »Övriga frågor«, where it stood
		// alone as the index's last section (2026-11-20).
		ids: [
			"vad-ar-sharia",
			"vad-ar-en-kadi",
			"vad-ar-jihad",
			"skillnad-islam-och-islamism",
			"vad-ar-sufism",
			"sunni-och-shia",
		],
	},
	{
		slug: "islam-och-andra-livsaskadningar",
		name: "Islam och andra livsåskådningar",
		short: "Jämförelse",
		intro:
			"Hur islam förhåller sig till judendomen, kristendomen, ateismen och andra sätt att se på Gud, skapelsen och världen.",
		ids: [
			"likheter-islam-kristendom-judendom",
			"jesus-i-islam",
			"vad-sager-islam-om-ateism",
			"vad-sager-islam-om-agnosticism",
			"islam-deism-och-sekularism",
			"islam-och-polyteism",
			"tror-muslimer-pa-karma",
		],
	},
	{
		slug: "historia",
		name: "Historia",
		short: "Historia",
		intro:
			"Om hur islam uppstod, utvandringen till Medina, de första kaliferna och det muslimska Spanien.",
		ids: [
			"nar-och-hur-uppstod-islam",
			"vad-var-hijra",
			"de-rattledda-kaliferna",
			"erovringen-av-mecka",
			"den-islamiska-guldaldern",
			"det-muslimska-spanien-al-andalus",
		],
	},
];

/** What /svar/ opens on, before any theme: one question with a large photograph, two in
 *  words alone, three with a card each. Chosen as a set, so that the six cover as much of a
 *  life as they can: the soul, one's own thoughts, how one treats people, the sky, the law
 *  and the water. None is repeated
 *  under its theme; the register has them all. */
export const SVAR_OPPNING = {
	lead: "kan-en-ai-fa-en-sjal",
	ord: [
		"far-man-offra-en-for-att-radda-flera",
		"ar-man-ansvarig-for-sina-tankar",
		"kan-man-be-fem-ganger-om-dagen-och-anda-forlora-allt",
	],
	cards: [
		"hur-ber-man-i-rymden",
		"vem-bar-skulden-nar-en-sjalvkorande-bil-krockar",
		"kan-man-aga-vatten",
	],
} as const;

/** The questions the front page names (FragorHome.astro): one with its photograph, three in
 *  words. The photograph is not one of a machine: the newest essays, AI-barometern and a
 *  fördjupning already speak of AI on that page. */
export const SVAR_FORSTASIDAN = {
	lead: "hur-ber-man-i-rymden",
	ord: ["ar-man-ansvarig-for-sina-tankar", "kan-en-ai-fa-en-sjal", "kan-man-aga-vatten"],
} as const;

/** The photograph of a question: shared with a fördjupning or an essay on the same subject,
 *  or its own (`alt` says what it shows, the file is `src/assets/images/svar/<id>.webp`),
 *  on the index and at the top of the answer (lib/svar-bild.ts). No photograph is named
 *  twice, so none can stand twice on the index. The cornerstone answers have their own
 *  art in lib/fakta.ts. */
type SvarBildKalla = { fordjupning: string } | { essay: string } | { alt: string };

export const SVAR_BILD: ReadonlyMap<string, SvarBildKalla> = new Map<string, SvarBildKalla>([
	["varfor-ater-muslimer-inte-griskott", { fordjupning: "griskott" }],
	["vad-ar-hijab", { fordjupning: "hijab" }],
	[
		"vad-sager-islam-om-livet-efter-doden",
		{
			alt: "En gammal man i stickad mössa sitter på huk i en nedbränd skog och ser på en liten rosa blomma som har kommit upp ur den svarta marken.",
		},
	],
	["finns-bevis-for-gud", { essay: "skogen-ar-inte-min-kyrka" }],
	["vad-ar-koranen", { fordjupning: "koranen" }],
	["hur-blir-man-muslim", { fordjupning: "konvertering" }],
	["vad-ar-halalslakt", { fordjupning: "halal" }],
	["aktenskap-i-islam", { fordjupning: "aktenskap" }],
	["vad-ar-jihad", { fordjupning: "jihad" }],
	["islam-och-big-bang", { essay: "samma-stjarnhimmel" }],
	[
		"de-rattledda-kaliferna",
		{
			alt: "En man leder bönen framför en rad män i en enkel bymoské med lerväggar och tak av palmblad.",
		},
	],
	// The questions of 2026-12-26.
	[
		"kan-en-ai-fa-en-sjal",
		{
			alt: "En ung man med skägg sitter vid fönstret på en spårvagn med ett robothuvud i knäet. Han håller handen på robotens hjässa och ser ut i mörkret och regnet.",
		},
	],
	[
		"far-man-prata-med-en-ai-kopia-av-en-dod",
		{
			alt: "En äldre kvinna i sjal står vid en garderob i en trång hall och håller en rock mot ansiktet. På golvet står flyttkartonger.",
		},
	],
	[
		"vem-bar-skulden-nar-en-sjalvkorande-bil-krockar",
		{
			alt: "En man har stannat sin vita bil på en ökenväg i skymningen. Mitt på vägen, i ljuset från strålkastarna, står en kamel.",
		},
	],
	[
		"har-djur-rattigheter",
		{
			alt: "En veterinär i sjal lägger förband om benet på en mager åsna, medan ägaren sitter på huk och lutar pannan mot djurets huvud.",
		},
	],
	[
		"tror-muslimer-pa-evolutionen",
		{
			alt: "En pojke i gul regnjacka och en äldre kvinna i sjal sitter på huk på en stenstrand och ser på ett fossil som han håller upp.",
		},
	],
	[
		"far-manniskan-forsoka-leva-for-evigt",
		{
			alt: "En gammal man med hatten i handen står i en hall och ser på en stor ståltank, medan kall ånga väller ut över golvet.",
		},
	],
	[
		"far-man-andra-ett-barns-gener",
		{
			alt: "En ung pappa i t-tröja håller ett nyfött barn nära ansiktet och ler. Bådas öron har samma form.",
		},
	],
	[
		"finns-det-liv-pa-andra-planeter",
		{
			alt: "En man i röd jacka sopar snö inne i skålen på ett stort radioteleskop vid en snöig kust.",
		},
	],
	[
		"far-muslimer-ata-odlat-kott",
		{
			alt: "En slaktare håller upp en liten bit kött i en pincett och granskar den, medan en kund ser på. Bakom honom hänger lammkött på krokar.",
		},
	],
	[
		"varfor-later-gud-oskyldiga-lida",
		{
			alt: "En man med skägg går till midjan i brunt översvämningsvatten med en sovande pojke på axlarna. Bakom honom hjälper två män gamla människor i en gummibåt, och bilarna står under vatten.",
		},
	],
	[
		"varfor-ar-det-svart-att-lagga-ifran-sig-mobilen",
		{
			alt: "På en full buss i regnet står och sitter folk böjda över sina mobiler. Bara en ung man med skägg och en bebis i röd mössa på sin pappas axel har lyft blicken, och de ser på varandra.",
		},
	],
	[
		"far-en-maskin-avgora-vem-som-ska-do",
		{
			alt: "En herde och en pojke står på en stenig sluttning bland sina getter och ser upp mot en klarblå himmel. Mannen skuggar ögonen med handen.",
		},
	],
	[
		"vad-ar-vi-skyldiga-dem-som-inte-ar-fodda",
		{
			alt: "En ensam arbetare i varselkläder lyser med lampa på bergväggen i en stor mörk tunnel. Marken är våt och full av hjulspår.",
		},
	],
	[
		"hur-vet-man-om-en-nyhet-ar-sann",
		{
			alt: "Fem äldre män sitter på en bänk mot en solbelyst vägg. En av dem viskar i grannens öra, en annan lutar sig fram för att höra, och mannen längst till höger, med vitt skägg, ser skeptisk ut.",
		},
	],
	[
		"far-muslimer-donera-organ",
		{
			alt: "En man i varselkläder springer med en vit låda i famnen genom snöstormen mot ett väntande flygplan. Bakom står en ambulans.",
		},
	],
	[
		"kan-man-vara-god-utan-gud",
		{
			alt: "En bärgare byter däck i snöfall på en mörk landsväg medan en äldre man håller ett paraply över honom.",
		},
	],
	[
		"har-man-ratt-till-privatliv",
		{
			alt: "En man på en stege skruvar upp en övervakningskamera på ett hyreshus. Bredvid drar en äldre kvinna i sjal undan gardinen i sitt köksfönster och tittar upp på honom.",
		},
	],
	[
		"hur-ber-man-i-rymden",
		{
			alt: "En man med skägg, i strumpor och långärmad tröja, står vågrätt i en rymdstation med fötterna under en bygel, höger hand över vänster på bröstet och blicken sänkt. I fönstret bakom honom syns jorden.",
		},
	],
	[
		"kan-en-maskin-tanka",
		{
			alt: "En båtbyggare står stilla inne i spanten till ett stort träskrov, med handen på ett av dem och en planka mot höften, och funderar.",
		},
	],
	[
		"vad-ar-singulariteten",
		{
			alt: "En renhjord och en renskötare på snöskoter passerar i snön framför en lång fönsterlös hall med rader av stora fläktar.",
		},
	],
	[
		"lever-vi-i-en-simulering",
		{
			alt: "En man i strumplästen, sedd rakt uppifrån, målar moln på en himmel av duk med en lång borste. Till höger är duken ännu vit.",
		},
	],
	[
		"kan-ett-dna-test-avgora-vem-som-ar-pappa",
		{
			alt: "En mörkhårig man och en rödhårig pojke i likadana arbetsbyxor sover lutade mot varandra på en nästan tom buss.",
		},
	],
	[
		"kan-man-aga-vatten",
		{
			alt: "En äldre bonde står barfota i en bevattningskanal under palmer och lyfter en stenlucka så att vattnet strömmar ut. En yngre man väntar med hackan i sin odling.",
		},
	],
	[
		"ar-man-ansvarig-for-sina-tankar",
		{
			alt: "En man med grått skägg sitter i en stol med en mössa full av elektroder och sladdar på huvudet och ler lite. Bakom en glasruta följer två forskare en skärm.",
		},
	],
	[
		"kan-man-be-fem-ganger-om-dagen-och-anda-forlora-allt",
		{
			alt: "Utanför en moské skäller en man med bönematta under armen ut ett ungt cykelbud. Cykeln har ramlat mot en bil, och maten ligger utspilld i snön.",
		},
	],
	[
		"finns-bevis-for-gud",
		{
			alt: "En gammal man med röd huvudduk och käpp står ensam bland sanddyner och ser på en rad fotspår som någon annan har lämnat över krönet.",
		},
	],
	[
		"far-man-offra-en-for-att-radda-flera",
		{
			alt: "En överlastad träbåt på en brun flod. Omkring trettio passagerare står tätt och sneglar på varandra, flera av dem mot en kraftig man som kramar sin väska och ser ned.",
		},
	],
	[
		"far-en-anka-bli-gravid-med-frysta-embryon",
		{
			alt: "En kvinna i mörk hijab sitter på passagerarplatsen i en parkerad bil med handen om säkerhetsbältet och ser mot förarplatsen, som är tom.",
		},
	],
]);

/** The essay or fördjupning whose photograph already stands over the answer, if any. */
export function lanadBild(id: string): string | undefined {
	const bild = SVAR_BILD.get(id);
	if (!bild || "alt" in bild) return undefined;
	return "essay" in bild ? bild.essay : bild.fordjupning;
}

/** The fördjupningar /svar/ shows: those on the themes' subjects, whose photographs stand
 *  nowhere above them. */
export const SVAR_FORDJUPNINGAR = [
	"rymden",
	"sjalen",
	"klimat-och-miljo",
	"evolutionen",
	"pengar",
	"artificiell-intelligens",
] as const;

/** The answer in one sentence, for the index. A line there is the description's first
 *  sentence, and for these it promised an answer instead of giving one (»Vad händer när
 *  man dör enligt islam?«) or gave half of it (»Nej.«). Each says only what the answer's
 *  own text says; the descriptions stay as they are, since search results show them. */
const KORTA_SVAR: ReadonlyMap<string, string> = new Map([
	[
		"vad-ar-sufism",
		"Sufism är den muslimska mystiken. Nya former av gudstjänst avvisas, och att be till döda helgon är avgudadyrkan.",
	],
	[
		"sunni-och-shia",
		"De är oense om vem som skulle leda muslimerna efter Muhammed. Sunniterna anser att Abu Bakr var rätt val och att ingen människa efter Muhammed har varit ofelbar.",
	],
	[
		"vad-ar-halalslakt",
		"Slaktaren skär upp halsen med ett snabbt snitt och uttalar Guds namn. I Sverige måste djuret först bedövas.",
	],
	[
		"vad-sager-islam-om-livet-efter-doden",
		"Själen lever vidare, och en dag får alla människor liv igen för att dömas av Gud.",
	],
	["finns-bevis-for-gud", "Ja, enligt islam finns bevisen både i naturen och i människan själv."],
	[
		"vad-ar-koranen",
		"Koranen är islams heliga skrift, och muslimer tror att den är Guds egna ord.",
	],
	[
		"koranen-och-embryologi",
		"Koranen beskriver hur en droppe säd steg för steg blir ett färdigt barn.",
	],
	[
		"forsta-uppenbarelsen",
		"Ängeln Gabriel kom till Muhammed en natt omkring år 610, i en grotta utanför Mecka.",
	],
	["skrev-muhammed-koranen", "Nej, muslimer tror att ängeln Gabriel läste upp Guds ord för honom."],
	[
		"tvagning-wudu",
		"Man tvättar ansikte, armar och fötter och stryker vatten över huvudet, och efter sömn eller toalettbesök gör man om det.",
	],
	[
		"vad-ar-kaba",
		"Kaba i Mecka är enligt Koranen det första hus som byggdes för att människor skulle dyrka Gud.",
	],
	["vad-ar-en-moske", "En moské är platsen där muslimer samlas för att be tillsammans."],
	[
		"varfor-ater-muslimer-inte-griskott",
		"Koranen förbjuder det, och i en av verserna står det att köttet är orent.",
	],
	[
		"far-muslimer-dricka-alkohol",
		"Koranen förbjuder det som berusar, och förbudet gäller också små mängder.",
	],
	[
		"vad-betyder-mashallah",
		"När man ser något vackert eller får höra något glädjande, för att påminna om att det kommer från Gud.",
	],
	[
		"aktenskap-i-islam",
		"Båda ska säga ja, mannen ger en brudgåva och de flesta lärda kräver också vittnen och en målsman för bruden.",
	],
	[
		"far-muslimska-man-ha-flera-fruar",
		"Upp till fyra, men bara om han kan behandla dem rättvist. I Sverige är månggifte förbjudet.",
	],
	[
		"islams-syn-pa-kvinnan",
		"Kvinnan och mannen har samma värde inför Gud men delvis olika plikter i familjen.",
	],
	[
		"vad-ar-hijab",
		"Hijab är den huvudduk som många muslimska kvinnor bär, och enligt alla fyra rättsskolorna är den en plikt.",
	],
	[
		"vad-sager-islam-om-abort",
		"Abort är i grunden förbjuden, och efter 120 dagar är den tillåten bara om moderns liv är i fara.",
	],
	[
		"manlig-omskarelse-i-islam",
		"Pojkar ska omskäras enligt alla fyra rättsskolorna, som en plikt eller som en stark rekommendation.",
	],
	[
		"vad-sager-islam-om-kvinnlig-omskarelse",
		"Könsstympning är förbjuden i islam, och Koranen nämner den inte.",
	],
	[
		"vad-sager-islam-om-hedersmord",
		"Islam förbjuder hedersmord, och att döda en oskyldig är en av de svåraste synderna.",
	],
	[
		"fyra-vittnen-och-valdtakt",
		"Nej, den som har blivit våldtagen behöver inte skaffa fram fyra vittnen. Kravet gäller den som anklagar någon för otukt.",
	],
	[
		"vad-sager-islam-om-agnosticism",
		"Enligt islam kan människan veta att Gud finns, och därför kan en muslim inte vara agnostiker.",
	],
	[
		"islam-deism-och-sekularism",
		"En muslim kan leva i ett sekulärt land, men deismen går inte att förena med islam.",
	],
	[
		"islam-och-polyteism",
		"Månggudadyrkan är den svåraste synden i islam och förlåts aldrig den som dör utan att ha ångrat sig.",
	],
	[
		"vilka-ar-guds-99-namn",
		"Bland dem finns den Nåderike, Konungen och Skaparen. I Ibn ʿUthaymīns lista står 81 av namnen i Koranen och 18 i hadith.",
	],
	[
		"ayat-al-kursi-pa-svenska",
		"Det betyder tronversen, och enligt Muhammed är den Koranens största vers.",
	],
	["vilka-profeter-finns-i-islam", "Koranen nämner tjugofem vid namn, från Adam till Muhammed."],
	[
		"hur-manga-ganger-om-dagen-ber-muslimer",
		"Fem gånger: i gryningen, mitt på dagen, på eftermiddagen, efter solnedgången och på kvällen.",
	],
	["nar-ar-fredagsbonen", "Mitt på dagen varje fredag, när tiden för middagsbönen har börjat."],
	[
		"vad-bryter-fastan",
		"Fastan bryts om man med flit äter, dricker, röker eller har samlag på dagen.",
	],
	[
		"vilka-behover-inte-fasta",
		"Barn, sjuka, resande och gamla som inte orkar. Under mens får man inte fasta.",
	],
	[
		"hur-mycket-ar-zakat-al-fitr",
		"Omkring 100 kronor per person, men beloppet skiljer sig mellan organisationerna.",
	],
	[
		"vilka-hogtider-firar-muslimer",
		"Två högtider om året: Eid al-Fitr efter ramadan och Eid al-Adha under vallfärden.",
	],
	[
		"hur-ber-man-eidbonen",
		"Man ber två rakʿa bakom en imam på högtidens morgon, med fler Allāhu akbar än vanligt.",
	],
	[
		"vad-sager-man-under-ramadan-och-eid",
		"Man säger ramadan mubarak till den som fastar och eid mubarak på högtiden.",
	],
	[
		"vilka-ar-islams-heliga-platser",
		"De tre heligaste är moskéerna i Mecka, Medina och Jerusalem.",
	],
	[
		"ar-gelatin-haram",
		"Gelatin från gris är haram enligt bland andra Islamiska fiqhrådet i Jidda, men gelatin från fisk eller halalslaktade nötkreatur är tillåtet.",
	],
	[
		"ar-mcdonalds-max-och-burger-king-halal",
		"Nej, ingen av de tre kedjorna säger att köttet är halal i Sverige.",
	],
	[
		"ar-svensk-kyckling-halal",
		"Nej, i regel inte. Halalkyckling har ett halalmärke, och om man får äta kyckling utan märket är de lärda oense.",
	],
	[
		"far-muslimer-ata-vildsvin",
		"Nej, vildsvin är svin. Älg, rådjur och hare får man äta om jakten har gått rätt till.",
	],
	[
		"far-muslimer-ata-skaldjur",
		"Ja, enligt de flesta lärda, men den hanafitiska rättsskolan tillåter bara fisk.",
	],
	[
		"ar-det-haram-att-ta-lan",
		"Att låna är tillåtet, men ränta är haram, både att ta och att betala.",
	],
	[
		"far-muslimer-ha-tatueringar",
		"Nej, men den som redan har en tatuering kan ändå bli muslim och ska be som alla andra.",
	],
	[
		"far-muslimer-fira-jul-och-fodelsedagar",
		"De fyra rättsskolorna säger nej till julfirande. Om födelsedagar är dagens lärda oense.",
	],
	[
		"firar-muslimer-nyar",
		"Islam har ingen nyårshögtid, men en del muslimer firar nyårsafton ändå.",
	],
	[
		"hur-gar-ett-muslimskt-brollop-till",
		"Paret ingår ett äktenskapsavtal inför vittnen, och sedan håller man fest.",
	],
	[
		"far-muslimer-gifta-sig-med-kristna",
		"En muslimsk man får gifta sig med en kristen kvinna, men en muslimsk kvinna bara med en muslim.",
	],
	[
		"muslimska-namn-som-passar-i-sverige",
		"Sara, Maryam, Leila, Adam, Elias, Noah och trettiofyra till, med betydelse och arabisk skrift.",
	],
	[
		"skillnad-niqab-burka-hijab",
		"Hijaben täcker håret, niqaben ansiktet utom ögonen och burkan hela kroppen.",
	],
	[
		"hur-gar-en-muslimsk-begravning-till",
		"Den döde tvättas och sveps i vitt tyg, man ber tillsammans och kroppen läggs i jorden.",
	],
	[
		"hur-manga-muslimer-i-sverige",
		"Omkring 840 000 år 2020 enligt Pew Research Center, men svenska enkäter ger lägre tal.",
	],
	[
		"hur-manga-muslimer-finns-i-varlden",
		"Omkring två miljarder, en fjärdedel av världens befolkning.",
	],
	["ar-boneutrop-tillatet-i-sverige", "Ja, men i högtalare utomhus krävs tillstånd av polisen."],
	[
		"skillnad-islam-och-islamism",
		"Islam är en religion, och islamism är en politisk riktning som vill att staten ska bygga på den.",
	],
	[
		"vad-ar-iftar-och-suhur",
		"Iftar är måltiden vid solnedgången, när fastan bryts, och suhur är måltiden före gryningen.",
	],
	[
		"dua-for-prov-resa-och-sjukdom",
		"Inför ett prov kan man läsa Moses bön i Koranen, och för resor och sjukdom finns böner från Muhammed.",
	],
	[
		"vad-far-muslimer-inte-ata",
		"Bland annat griskött, blod och djur som har dött av sig själva. Alkohol är också förbjuden.",
	],
	[
		"ar-snus-haram",
		"Ja, de flesta lärda räknar tobak som haram, men om vitt snus finns det få svar.",
	],
	[
		"skillnad-halal-och-kosher",
		"Halal är det som muslimer får äta och kosher det som judar får äta. Griskött är förbjudet för båda.",
	],
	[
		"hur-manga-sidor-och-suror-har-koranen",
		"114 suror, och 604 sidor i den arabiska utgåva som trycks i Medina.",
	],
	[
		"hur-skapades-varlden-enligt-islam",
		"Gud skapade himlarna och jorden på sex dagar och den första människan, Adam, av lera.",
	],
	["ar-det-haram-att-spela", "Spel är i grunden tillåtna, men att spela om pengar är haram."],
	[
		"koranen-pa-svenska",
		"Hela Koranen finns gratis på koranensbudskap.se och quran.com, i Bernströms översättning.",
	],
	[
		"ar-aktier-haram",
		"Aktier är inte haram i sig, men företaget får inte leva på något förbjudet, som ränta eller alkohol.",
	],
	[
		"likheter-islam-kristendom-judendom",
		"Alla tre tror på en enda Gud, på profeter och på heliga skrifter, men bara kristna tror att Jesus är Guds son.",
	],
	[
		"vad-svarar-man-pa-salam-aleikum",
		"Man svarar wa aleikum salam, som betyder att man önskar den andre frid tillbaka.",
	],
	["far-muslimer-ha-katt", "Ja, katten räknas som ren och får gå fritt i hemmet."],
	[
		"vad-gor-en-imam",
		"Imamen leder bönen i moskén, och i Sverige är det ofta han som predikar, viger par och leder begravningar.",
	],
	["vad-betyder-haram", "Haram betyder förbjudet. Att göra något som är haram är en synd."],
	[
		"nar-och-hur-dog-profeten-muhammed",
		"En måndag i juni 632, efter knappt två veckors sjukdom, hemma i Medina. Han blev 63 år.",
	],
	[
		"nar-skrevs-koranen",
		"Från omkring år 610 till 632, och den samlades till en bok omkring år 633.",
	],
	[
		"vilket-ar-ar-det-enligt-islam",
		"År 1448, fram till omkring den 6 juni 2027. Åren räknas från 622.",
	],
	[
		"nar-och-hur-uppstod-islam",
		"I Mecka omkring år 610, när Muhammed fick den första uppenbarelsen.",
	],
	[
		"vad-betyder-wallah",
		"Wallah betyder »vid Gud« och är en ed. I svensk slang är det ungefär »jag lovar«.",
	],
	[
		"vad-hette-muhammeds-familj",
		"Föräldrarna hette ʿAbd Allāh och Āmina, den första hustrun Khadīja. Han fick sju barn.",
	],
	[
		"vad-ar-en-minaret",
		"Ett torn vid en moské, varifrån man ropar till bön. De flesta svenska moskéer saknar ett.",
	],
	[
		"vad-ar-laylat-al-qadr",
		"Natten då Koranen började sändas ned, en av ramadans tio sista nätter.",
	],
	["vad-ar-tarawih", "En frivillig bön som muslimer ber på kvällarna under ramadan."],
	["vad-ar-umra", "Den mindre vallfärden till Mecka, som kan göras när som helst under året."],
	[
		"vad-betyder-drommar-i-islam",
		"Goda drömmar kommer från Gud, onda från djävulen, och andra från det man själv tänker på.",
	],
	[
		"vad-ar-djinner",
		"Varelser som Gud har skapat av eld och som människor i vanliga fall inte kan se.",
	],
	["vilket-hall-ar-mecka", "Åt sydost. Från Stockholm är riktningen 148 grader."],
	[
		"adam-och-eva-i-islam",
		"Ja. Adam var den första människan och den förste profeten, och Eva var hans hustru.",
	],
	["vad-ar-zamzam", "Vatten från Zamzam, en brunn intill Kaba i Mecka."],
	["far-man-be-med-nagellack", "Ja, om man gjorde tvagningen innan man målade naglarna."],
	[
		"ar-det-haram-att-farga-haret",
		"Nej, men de lärda är oense om svart är förbjudet eller bara ogillat.",
	],
	[
		"far-muslimska-man-bara-guld",
		"För att Muhammed förbjöd det. En ring av silver får en man bära.",
	],
	[
		"varfor-har-muslimska-man-skagg",
		"För att Muhammed hade skägg och sade åt andra män att låta skägget växa.",
	],
	// The questions of 2026-12-26.
	[
		"varfor-later-gud-oskyldiga-lida",
		"Ingen vet varför just ett visst barn dör, men ingen orätt glöms bort, och Muhammed grät själv över sin son.",
	],
	[
		"kan-man-vara-god-utan-gud",
		"Den som inte tror kan göra mycket gott, men inför Gud räcker goda gärningar inte utan tro.",
	],
	[
		"kan-en-ai-fa-en-sjal",
		"Nej, själen kommer från Gud, och att en maskin säger att den känner något bevisar ingenting.",
	],
	[
		"far-muslimer-donera-organ",
		"Flera stora fatwaråd säger ja, men de är oense om när en hjärndöd människa är död.",
	],
	[
		"far-muslimer-ata-odlat-kott",
		"Ja, enligt fiqhakademin i Jidda, om cellen kommer från ett tillåtet djur och inget förbjudet blandas in.",
	],
	[
		"finns-det-liv-pa-andra-planeter",
		"Koranen talar om levande varelser i himlarna, men om de finns på andra planeter lämnar islam öppet.",
	],
	[
		"lever-vi-i-en-simulering",
		"Ingen har kunnat visa det, och enligt islam är världen verklig och skapad av Gud.",
	],
	[
		"hur-ber-man-i-rymden",
		"Fem böner på 24 timmar, vänd mot jorden om det går, och med de rörelser som tyngdlösheten tillåter.",
	],
	[
		"far-manniskan-forsoka-leva-for-evigt",
		"Man får söka bot mot sjukdomar och försöka leva länge, men döden går inte att bota.",
	],
	[
		"far-man-andra-ett-barns-gener",
		"Man får ändra gener för att bota ett sjukt barn, men inte för att ge barnet bättre anlag.",
	],
	[
		"kan-en-maskin-tanka",
		"En AI kan räkna ut svåra svar, men den vill ingenting och kan inte stå till svars.",
	],
	[
		"far-man-prata-med-en-ai-kopia-av-en-dod",
		"De lärda avråder från samtalet, och att lägga nya ord i en död människas mun är förbjudet.",
	],
	[
		"vad-ar-singulariteten",
		"En tänkt punkt då maskinerna växer förbi människan, och för en muslim rubbar den inte tron.",
	],
	[
		"vad-ar-vi-skyldiga-dem-som-inte-ar-fodda",
		"De levande får inte ta allt. Därför delade kalifen ʿUmar aldrig ut Iraks åkrar till sina soldater.",
	],
	[
		"har-man-ratt-till-privatliv",
		"Ja. Koranen förbjuder människor att spionera på varandra, och den som gör det gör fel också när misstanken stämmer.",
	],
	[
		"ar-man-ansvarig-for-sina-tankar",
		"Nej, inte för tankar som kommer av sig själva, bara för dem man håller fast vid, uttalar eller handlar efter.",
	],
	[
		"hur-vet-man-om-en-nyhet-ar-sann",
		"Man frågar vem som såg det, hur berättaren kan veta det och om han brukar tala sanning.",
	],
	[
		"varfor-ar-det-svart-att-lagga-ifran-sig-mobilen",
		"Apparna är byggda för att hålla kvar den som tittar, och det man gör ofta blir en vana.",
	],
	[
		"kan-man-be-fem-ganger-om-dagen-och-anda-forlora-allt",
		"Ja, den som har gjort andra illa kan få betala med sina goda gärningar på domedagen.",
	],
	[
		"tror-muslimer-pa-evolutionen",
		"Muslimer avvisar att människan har utvecklats ur djur, men om djurens ursprung är de lärda oense.",
	],
	[
		"vem-bar-skulden-nar-en-sjalvkorande-bil-krockar",
		"Människor svarar för skadan, aldrig maskinen, och de gamla reglerna om skenande hästar har börjat prövas på bilar.",
	],
	[
		"far-en-maskin-avgora-vem-som-ska-do",
		"Nej, ett beslut om någons liv kräver en människa som har förvissat sig och som får svara för det.",
	],
	[
		"ar-bitcoin-haram",
		"De lärda är oense: Egyptens fatwaämbete säger nej, Malaysias shariaråd säger ja på vissa villkor.",
	],
	[
		"kan-ett-dna-test-avgora-vem-som-ar-pappa",
		"Testet kan visa vem som är biologisk pappa, men inte ta ifrån barnet pappan i äktenskapet.",
	],
	[
		"kan-man-aga-vatten",
		"Vattnet i kannan men inte i floden, och den som har en brunn måste låta den törstige dricka.",
	],
	[
		"har-djur-rattigheter",
		"Ja, till mat, vila och skydd, och på domedagen ska också de få sin rätt.",
	],
	[
		"far-man-offra-en-for-att-radda-flera",
		"Nej, svarade al-Ghazālī och flera andra: en oskyldig får inte dödas för att andra ska leva, hur många de än är.",
	],
	[
		"far-en-anka-bli-gravid-med-frysta-embryon",
		"Nej, enligt de flesta fatwor, för äktenskapet upphör när mannen dör. Några lärda tillåter det under väntetiden.",
	],
]);

/** The question alone: what a title adds after its question mark is for the search engines. */
export function frageTitel(title: string): string {
	return title.replace(/\?\s.*$/, "?");
}

/** An answer's one line on the index: its own short answer, else the description's first
 *  sentence (a max of 0 keeps exactly one; with a second the list grew 41 %). */
export function kortSvar(id: string, description: string): string {
	return KORTA_SVAR.get(id) ?? swedishQuotes(leadSentences(description, 0));
}

/** The opening paragraph of an answer, which is the answer itself, for the question a
 *  section opens on. Bold and links go; italics stay, for `inlineMarkdown`. */
export function svarIngress(body: string): string {
	const paragraph = body
		.split(/\n\s*\n/)
		.map((block) => block.trim())
		.find((block) => block && !/^(?:#|!\[|>|-|\d+\.|`)/.test(block));
	return (paragraph ?? "").replaceAll("**", "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
}

/** The section an answer belongs to, for the kicker over its title (Kicker.astro, as an
 *  essay's ämne): a cornerstone answer's cluster on /vad-ar-islam/, whether it is one of
 *  the cluster's items or its overview, else its /svar/ category. The pillars' overview
 *  (`islams-fem-pelare`) matched neither, since the lookup checked items only, and opened
 *  without a kicker until 2026-11-20. */
export function answerSection(id: string): { name: string; href: string } | null {
	const cluster = FAKTA_CLUSTERS.find(
		(c) => c.overview === id || c.items.some((i) => i.svarSlug === id),
	);
	if (cluster) return { name: cluster.name, href: `/vad-ar-islam/#${cluster.slug}` };
	const category = SVAR_CATEGORIES.find((c) => c.ids.includes(id));
	return category ? { name: category.name, href: `/svar/#${category.slug}` } : null;
}

/** Group the FRÅGOR & SVAR corpus into the themed sections above, preserving each
 *  section's curated order. Cornerstone answers (the Five Pillars + six Articles
 *  of Faith — `FAKTA_SLUGS`) are dropped first: they live in the FAKTA hub, not in
 *  this index. Any remaining answer not assigned to a section is collected into a
 *  trailing "Övriga frågor" group (alphabetical), so adding a new `/svar/` page can
 *  never make it disappear from the list. Empty sections are dropped. */
export function groupSvar(
	entries: SvarEntry[],
): { category: SvarCategory; entries: SvarEntry[] }[] {
	const questions = entries.filter((e) => !FAKTA_SLUGS.has(e.id));
	const byId = new Map(questions.map((e) => [e.id, e]));
	const used = new Set<string>();

	const groups = SVAR_CATEGORIES.map((category) => {
		const list = category.ids.map((id) => byId.get(id)).filter((e): e is SvarEntry => Boolean(e));
		for (const e of list) used.add(e.id);
		return { category, entries: list };
	}).filter((g) => g.entries.length > 0);

	const rest = questions
		.filter((e) => !used.has(e.id))
		.sort((a, b) => a.data.title.localeCompare(b.data.title, "sv"));
	if (rest.length > 0) {
		groups.push({
			category: { slug: "ovrigt", name: "Övriga frågor", intro: "", ids: [] },
			entries: rest,
		});
	}

	return groups;
}
