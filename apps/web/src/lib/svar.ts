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
	/** The question the section opens on, under its photograph (SVAR_BILD). */
	lead?: string;
	ids: string[];
}

// Ordered belief → sources → practice → daily life → society → concepts →
// comparative → history. The cornerstone Five Pillars + six Articles of Faith are
// NOT listed here — they live in the image-led FAKTA hub (lib/fakta.ts) and are
// filtered out of this index by `groupSvar` so the two sections never duplicate
// each other. Every remaining /svar/ id appears in exactly one section; any new
// answer not listed (and not a FAKTA slug) falls into a trailing "Övriga frågor"
// group so it can never silently vanish from the list.
export const SVAR_CATEGORIES: SvarCategory[] = [
	{
		slug: "tron",
		name: "Tro och tänkande",
		short: "Tro",
		intro: "Guds enhet (tawhid), meningen med skapelsen, bevisen för Gud och livet efter döden.",
		lead: "finns-bevis-for-gud",
		ids: [
			"vad-ar-tawhid",
			"vilka-ar-guds-99-namn",
			"vad-sager-islam-om-livet-efter-doden",
			"hur-skapades-varlden-enligt-islam",
			"adam-och-eva-i-islam",
			"varfor-skapade-gud-manniskan",
			"vad-ar-djinner",
			"finns-bevis-for-gud",
			"tro-och-handling-i-islam",
			"vad-betyder-drommar-i-islam",
		],
	},
	{
		slug: "koranen-och-profeten",
		name: "Koranen och profeten Muhammed",
		short: "Koranen",
		intro:
			"Var uppenbarelsen kommer ifrån, hur profetens liv såg ut och vad hans exempel (sunna) betyder.",
		lead: "vad-ar-koranen",
		ids: [
			"vad-ar-koranen",
			"nar-skrevs-koranen",
			"koranen-pa-svenska",
			"hur-manga-sidor-och-suror-har-koranen",
			"vad-betyder-al-fatiha",
			"ayat-al-kursi-pa-svenska",
			"koranen-och-embryologi",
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
		lead: "hur-blir-man-muslim",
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
		lead: "vad-ar-halalslakt",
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
			"ar-det-haram-att-ta-lan",
			"ar-aktier-haram",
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
		lead: "aktenskap-i-islam",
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
			"vad-sager-islam-om-abort",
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
		lead: "vad-ar-jihad",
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
		lead: "islam-och-big-bang",
		ids: [
			"likheter-islam-kristendom-judendom",
			"jesus-i-islam",
			"vad-sager-islam-om-ateism",
			"vad-sager-islam-om-agnosticism",
			"islam-deism-och-sekularism",
			"islam-och-polyteism",
			"islam-och-big-bang",
			"tror-muslimer-pa-karma",
		],
	},
	{
		slug: "historia",
		name: "Historia",
		short: "Historia",
		intro:
			"Om hur islam uppstod, utvandringen till Medina, de första kaliferna och det muslimska Spanien.",
		lead: "de-rattledda-kaliferna",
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

/** The three questions /svar/ opens on, among the most read of those it lists (Search
 *  Console, November 2026). Each keeps its line in its own section too. */
export const VANLIGA_FRAGOR = [
	"varfor-ater-muslimer-inte-griskott",
	"vad-ar-hijab",
	"vad-sager-islam-om-livet-efter-doden",
] as const;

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
]);

/** The essay or fördjupning whose photograph already stands over the answer, if any. */
export function lanadBild(id: string): string | undefined {
	const bild = SVAR_BILD.get(id);
	if (!bild || "alt" in bild) return undefined;
	return "essay" in bild ? bild.essay : bild.fordjupning;
}

/** The fördjupningar /svar/ closes on: three whose photographs stand nowhere above them. */
export const SVAR_FORDJUPNINGAR = ["islam-i-sverige", "sharia", "muhammed"] as const;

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
		"Barn, sjuka, resande och gamla som inte orkar. Den som har mens får inte fasta.",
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
]);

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
