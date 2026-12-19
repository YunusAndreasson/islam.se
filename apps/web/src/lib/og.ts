import { readFileSync } from "node:fs";
import { join } from "node:path";
import satori from "satori";
import sharp from "sharp";

// Reuse the print fonts already vendored for the PDF (scripts/fonts). Satori
// converts text to vector paths using these, so the rasterised PNG carries no
// font dependency. Build-time only — these endpoints are prerendered (§11 OG).
// Resolve from cwd (apps/web during build); import.meta.url would point into
// the bundled dist/ chunk after Vite rewrites it.
const fontDir = join(process.cwd(), "scripts/fonts");
const sourceSemibold = readFileSync(join(fontDir, "SourceSans3-SemiBold.ttf"));
const sourceRegular = readFileSync(join(fontDir, "SourceSans3-Regular.ttf"));
const literataItalic = readFileSync(join(fontDir, "Literata-RegularItalic.ttf"));

// Warm palette, matching the site's light surface (tokens.css) — change both together.
const BG = "#fff6e8";
const TEXT = "#1a1914";
const MUTED = "#6c6357";
const ACCENT = "#3a3830";
// Over a photo the card composes in the site's shadow ink (tokens.css --shadow-ink, here
// as channels) and its warm white, never pure black and white: the site has no #fff anywhere,
// and a share card is the site's face on someone else's page.
const HERO_WHITE = "245,240,232";
const HERO_BLACK = "20,18,14";

export interface OgInput {
	kicker: string;
	title: string;
	framing: string;
	/**
	 * Optional hero photo, pre-resized to 1200×630 (jpeg/png/webp bytes). When
	 * present the card becomes the photo with the title laid over a dark scrim —
	 * the essay's own image, on-brand and correctly 1200×630. Without it (tänkare,
	 * trådar) the card falls back to the warm text layout.
	 */
	bgImage?: Buffer;
}

// Satori accepts a lightweight VDOM object at runtime, but its published types
// expect React's ReactNode. Build the tree as plain objects and cast on call.
type SatoriNode = Parameters<typeof satori>[0];

// biome-ignore lint/suspicious/noExplicitAny: satori's plain-object VDOM
function el(type: string, style: Record<string, unknown>, children: any): any {
	return { type, props: { style, children } };
}

const titleSize = (title: string) => (title.length > 22 ? 78 : 96);

// The mark, in the two sets the rest of the brand uses. Blue always sits outermost:
// gold measures 1.75:1 on the cream card and cannot carry an outer edge.
const MARK_BLUE = "#2a557f";
const MARK_GOLD = "#e1b761";
const MARK_BLUE_DARK = "#4b739d";
const MARK_GOLD_DARK = "#fad486";

/**
 * The brand line, set as `islam●se` — the mark standing in for the domain's full
 * stop, exactly as the site's mast sets it. `dark` picks the lifted pair for the
 * photo card, whose scrim would swallow the deep blue.
 */
function wordmark(fontSize: number, colour: string, dark = false) {
	const d = Math.round(fontSize * 0.62);
	const core = d * Math.SQRT1_2;
	return el(
		"div",
		{
			display: "flex",
			alignItems: "center",
			fontSize,
			fontWeight: 600,
			letterSpacing: 2,
			color: colour,
		},
		[
			el("div", { display: "flex" }, "islam"),
			el(
				"div",
				{
					display: "flex",
					alignItems: "center",
					justifyContent: "center",
					width: d,
					height: d,
					borderRadius: d,
					backgroundColor: dark ? MARK_BLUE_DARK : MARK_BLUE,
					marginLeft: 5,
					marginRight: 5,
					// Flex centring sits on the line box; the cap band is above it.
					marginBottom: Math.round(fontSize * 0.08),
				},
				[
					el(
						"div",
						{
							display: "flex",
							width: core,
							height: core,
							borderRadius: core,
							backgroundColor: dark ? MARK_GOLD_DARK : MARK_GOLD,
						},
						[],
					),
				],
			),
			el("div", { display: "flex" }, "se"),
		],
	);
}

// The text-only card (tänkare / trådar): warm surface, kicker + title + framing.
function textCard({ kicker, title, framing }: OgInput) {
	return el(
		"div",
		{
			width: "100%",
			height: "100%",
			display: "flex",
			flexDirection: "column",
			justifyContent: "space-between",
			padding: "84px 88px",
			backgroundColor: BG,
			color: TEXT,
			fontFamily: "Source Sans 3",
		},
		[
			el("div", { display: "flex", flexDirection: "column", width: 1024 }, [
				el(
					"div",
					{ fontSize: 26, fontWeight: 600, letterSpacing: 4, color: MUTED, marginBottom: 28 },
					kicker.toUpperCase(),
				),
				el(
					"div",
					{
						fontSize: title.length > 40 ? 62 : titleSize(title),
						maxWidth: 1024,
						fontWeight: 600,
						letterSpacing: -2,
						lineHeight: 1.05,
						color: TEXT,
					},
					title,
				),
				el(
					"div",
					{
						fontFamily: "Literata",
						fontStyle: "italic",
						fontSize: 32,
						lineHeight: 1.4,
						color: ACCENT,
						marginTop: 34,
						maxWidth: 880,
						lineClamp: 3,
					},
					framing,
				),
			]),
			el("div", { position: "absolute", bottom: 60, left: 88, display: "flex" }, [
				wordmark(28, MUTED),
			]),
		],
	);
}

// The photo card (essays with a hero): full-bleed image, a bottom-weighted dark
// scrim for legibility, kicker + title in white, wordmark top-right.
function photoCard({ kicker, title, bgImage }: OgInput) {
	const dataUri = `data:image/jpeg;base64,${(bgImage as Buffer).toString("base64")}`;
	return el(
		"div",
		{
			width: "100%",
			height: "100%",
			display: "flex",
			position: "relative",
			fontFamily: "Source Sans 3",
		},
		[
			{
				type: "img",
				props: {
					src: dataUri,
					width: 1200,
					height: 630,
					style: {
						position: "absolute",
						top: 0,
						left: 0,
						width: 1200,
						height: 630,
						objectFit: "cover",
					},
				},
			},
			el(
				"div",
				{
					position: "absolute",
					top: 0,
					left: 0,
					width: 1200,
					height: 630,
					display: "flex",
					backgroundImage: `linear-gradient(180deg, rgba(${HERO_BLACK},0.15) 0%, rgba(${HERO_BLACK},0.30) 45%, rgba(${HERO_BLACK},0.86) 100%)`,
				},
				[],
			),
			el(
				"div",
				{
					position: "absolute",
					left: 0,
					bottom: 0,
					width: 1200,
					display: "flex",
					flexDirection: "column",
					padding: "0 88px 80px",
				},
				[
					el(
						"div",
						{
							fontSize: 26,
							fontWeight: 600,
							letterSpacing: 4,
							color: `rgba(${HERO_WHITE},0.82)`,
							marginBottom: 22,
						},
						kicker.toUpperCase(),
					),
					el(
						"div",
						{
							fontSize: titleSize(title),
							fontWeight: 600,
							letterSpacing: -2,
							lineHeight: 1.05,
							color: `rgb(${HERO_WHITE})`,
							maxWidth: 1024,
						},
						title,
					),
				],
			),
			el("div", { position: "absolute", top: 64, right: 88, display: "flex" }, [
				wordmark(28, `rgba(${HERO_WHITE},0.82)`, true),
			]),
		],
	);
}

export async function renderOg(input: OgInput): Promise<Buffer> {
	const tree = input.bgImage ? photoCard(input) : textCard(input);

	const svg = await satori(tree as SatoriNode, {
		width: 1200,
		height: 630,
		fonts: [
			{ name: "Source Sans 3", data: sourceSemibold, weight: 600, style: "normal" },
			{ name: "Source Sans 3", data: sourceRegular, weight: 400, style: "normal" },
			{ name: "Literata", data: literataItalic, weight: 400, style: "italic" },
		],
	});

	// Quantised PNG, not the default truecolour one. The cards were averaging 476 kB
	// and the worst reached 1,36 MB — over WhatsApp's 600 kB ceiling for a link
	// preview, so the biggest essays were being shared with no image at all. A
	// palette drops the same six cards from 7,1 MB to 1,9 MB (−73 %) with nothing
	// visible lost: these are a photo under a heavy dark scrim plus flat white type,
	// which is exactly the material 256 colours handles well. Staying on PNG keeps
	// the /og/<slug>.png URL and its Content-Type, so already-scraped cards and the
	// og-cache on disk stay valid — jpeg would be smaller again but moves the route.
	return sharp(Buffer.from(svg))
		.png({ compressionLevel: 9, palette: true, quality: 90 })
		.toBuffer();
}
