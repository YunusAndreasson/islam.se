// Single source of truth for the islam.se mark across every surface it appears on.
//
// Run: node scripts/generate-brand-assets.mjs   (from apps/web)
//
// ⚠️ Writes into apps/mobile/assets/images as well as apps/web/public. It lives here
// because sharp is a dependency of apps/web only — apps/mobile is a separate pnpm root.
// Regenerate ALL surfaces from this script; never hand-edit a single icon, or the
// surfaces drift.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import satori from "satori";
import sharp from "sharp";

const WEB = join(process.cwd(), "public");
const MOBILE = join(process.cwd(), "../mobile/assets/images");

// ---------------------------------------------------------------- geometry
// Inner radius is R/√2 — the incircle of the khatam (square + 45°-rotated square)
// the site carried before. It makes the gold core exactly half the outer disc's
// area, so ring and core carry equal ink.
const RATIO = 1 / Math.SQRT2;

// ---------------------------------------------------------------- colour
// Two sets: no single pair clears both grounds. Blue ALWAYS sits outermost —
// gold measures 1.75:1 on cream and cannot carry an outer edge.
const BLUE = "#2a557f";
const GOLD = "#e1b761";
const BLUE_DARK = "#4b739d";
const GOLD_DARK = "#fad486";
const CREAM = "#fff6e8";
// Installed icons use the blue tile itself as the outer field. The gold
// diameter is relative to the visible tile after each platform masks it.
const TILE_CORE = 0.54;
const ANDROID_VIEWPORT = 72 / 108;
const MASKABLE_VIEWPORT = 0.8;

function tile(size, viewport = 1) {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
	<rect width="100%" height="100%" fill="${BLUE}"/>
	<circle cx="${size / 2}" cy="${size / 2}" r="${(size * TILE_CORE * viewport) / 2}" fill="${GOLD}"/>
</svg>`;
}

/** Two-tone concentric mark. `scale` is mark diameter ÷ canvas edge. */
function disc({ size, blue, gold, scale }) {
	const c = size / 2;
	const R = (size * scale) / 2;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${R.toFixed(3)}" fill="${blue}"/><circle cx="${c}" cy="${c}" r="${(R * RATIO).toFixed(3)}" fill="${gold}"/></svg>`;
}

/** One-colour reduction: an annulus, so "circle in circle" survives without hue.
    A filled disc would collapse the mark into a dot. */
function annulus({ size, colour = "#ffffff", scale }) {
	const c = size / 2;
	const R = (size * scale) / 2;
	const r = R * RATIO;
	// evenodd on two subpaths knocks the core out, keeping real transparency —
	// drawing the core in the background colour would break every tinted surface.
	const ring = `M ${c} ${c - R} A ${R} ${R} 0 1 0 ${c} ${c + R} A ${R} ${R} 0 1 0 ${c} ${c - R} Z M ${c} ${c - r} A ${r} ${r} 0 1 1 ${c} ${c + r} A ${r} ${r} 0 1 1 ${c} ${c - r} Z`;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><path d="${ring}" fill="${colour}" fill-rule="evenodd"/></svg>`;
}

async function png(svg, out, { opaque = false, jpeg = false } = {}) {
	mkdirSync(dirname(out), { recursive: true });
	const img = sharp(Buffer.from(svg));
	if (opaque) img.removeAlpha();
	await (jpeg ? img.jpeg({ quality: 92 }) : img.png()).toFile(out);
	return out;
}

const done = [];
const note = (p, what) => done.push(`  ${p.replace(process.cwd(), ".").padEnd(52)} ${what}`);

// ---------------------------------------------------------------- web
// The favicon is TRANSPARENT. It used to carry a cream tile so the mark always sat
// on the light ground the deep blue was chosen for — but a tab strip is not a page:
// the tile read as a pale sticker in every dark browser chrome, and it cost the mark
// a third of its diameter (r 11 of 16) to draw a background nobody wanted.
//
// Dropping the tile reintroduces the problem the tile solved, so the file solves it
// properly instead: an SVG favicon may carry a media query, and Chrome and Firefox
// honour it. Light chrome gets the cream-ground pair, dark chrome the dark-ground
// pair — the same two sets tokens.css keeps, for the same reason (blue measures
// 7.22:1 on cream and 2.07:1 on the dark ground, so one pair cannot serve both).
//
// r 15 of 16 leaves a single pixel of breathing room at 32px and lets the mark use
// the space the tile was occupying.
//
// ⚠️ Only this file goes transparent. apple-touch-icon and the maskable icon keep
// their grounds: iOS composites a touch icon onto its own background and Android
// crops a maskable one, so transparency there produces a hole, not a silhouette.
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
	<title>islam.se</title>
	<style>
		.ring { fill: ${BLUE} }
		.core { fill: ${GOLD} }
		@media (prefers-color-scheme: dark) {
			.ring { fill: ${BLUE_DARK} }
			.core { fill: ${GOLD_DARK} }
		}
	</style>
	<circle class="ring" cx="16" cy="16" r="15"/>
	<circle class="core" cx="16" cy="16" r="${(15 * RATIO).toFixed(3)}"/>
</svg>
`;
writeFileSync(join(WEB, "favicon.svg"), FAVICON);
note(join(WEB, "favicon.svg"), "mark, transparent, scheme-aware");

// Same mark for what can't read an SVG favicon: older Safari, feed readers, crawlers that
// ask for /favicon.ico. An .ico is a list of PNGs behind a 6-byte header and 16 bytes each.
const icoSizes = [32, 48];
const icoImages = await Promise.all(
	icoSizes.map((size) =>
		sharp(Buffer.from(disc({ size, blue: BLUE, gold: GOLD, scale: 30 / 32 })))
			.png()
			.toBuffer(),
	),
);
const icoHead = Buffer.alloc(6 + 16 * icoSizes.length);
icoHead.writeUInt16LE(1, 2);
icoHead.writeUInt16LE(icoSizes.length, 4);
let icoOffset = icoHead.length;
for (const [i, image] of icoImages.entries()) {
	const entry = 6 + 16 * i;
	icoHead.writeUInt8(icoSizes[i], entry);
	icoHead.writeUInt8(icoSizes[i], entry + 1);
	icoHead.writeUInt16LE(1, entry + 4);
	icoHead.writeUInt16LE(32, entry + 6);
	icoHead.writeUInt32LE(image.length, entry + 8);
	icoHead.writeUInt32LE(icoOffset, entry + 12);
	icoOffset += image.length;
}
writeFileSync(join(WEB, "favicon.ico"), Buffer.concat([icoHead, ...icoImages]));
note(join(WEB, "favicon.ico"), "32 and 48, light pair");

// Standalone vector mark, no tile. Used by the PDF title page (Typst) and anywhere
// the mark must sit on a ground the file itself does not own.
writeFileSync(
	join(WEB, "brand-mark.svg"),
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
	<title>islam.se</title>
	<circle cx="50" cy="50" r="50" fill="${BLUE}"/>
	<circle cx="50" cy="50" r="${(50 * RATIO).toFixed(3)}" fill="${GOLD}"/>
</svg>
`,
);
note(join(WEB, "brand-mark.svg"), "standalone vector mark");

for (const [size, name, viewport = 1] of [
	[180, "apple-touch-icon.png"],
	[192, "icon-192.png"],
	[512, "icon-512.png"],
	[512, "icon-maskable-512.png", MASKABLE_VIEWPORT],
]) {
	// Leave corners square for the system mask.
	await png(tile(size, viewport), join(WEB, name), { opaque: true });
	note(join(WEB, name), `${size}px, blue tile`);
}

// ---------------------------------------------------------------- mobile
// The fallback tile is also used in the mobile UI. Apple applies materials and
// appearance colours to the separate gold disc in the Icon Composer document.
await png(tile(1024), join(MOBILE, "icon.png"), { opaque: true });
note(join(MOBILE, "icon.png"), "1024, Expo fallback");
const sun = join(MOBILE, "Islam.icon/Assets/Sun.svg");
mkdirSync(dirname(sun), { recursive: true });
writeFileSync(
	sun,
	`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <circle cx="512" cy="512" r="${512 * TILE_CORE}" fill="${GOLD}"/>
</svg>
`,
);
note(sun, "Icon Composer foreground");

// Play takes a 32-bit full square with opaque pixels and supplies its own mask.
const play = join(MOBILE, "../../store/google/play-icon-512.png");
await png(tile(512), play);
note(play, "512, Google Play");

// Keep the blue surround for launcher motion and a matching themed silhouette.
const adaptiveScale = (TILE_CORE * ANDROID_VIEWPORT) / RATIO;
await png(
	disc({ size: 1024, blue: BLUE, gold: GOLD, scale: adaptiveScale }),
	join(MOBILE, "adaptive-icon.png"),
);
note(join(MOBILE, "adaptive-icon.png"), "1024, adaptive foreground");

await png(
	annulus({ size: 1024, scale: adaptiveScale }),
	join(MOBILE, "adaptive-icon-monochrome.png"),
);
note(join(MOBILE, "adaptive-icon-monochrome.png"), "1024, Material You silhouette");

// Android strips colour from notification icons and keeps only the alpha.
await png(annulus({ size: 512, scale: 0.78 }), join(MOBILE, "notification-icon.png"));
note(join(MOBILE, "notification-icon.png"), "512, alpha silhouette");

// Retain the transparent mark exports. The native launch screen stays plain.
await png(
	disc({ size: 1024, blue: BLUE, gold: GOLD, scale: 0.62 }),
	join(MOBILE, "splash-icon.png"),
);
note(join(MOBILE, "splash-icon.png"), "1024, transparent, light pair");

await png(
	disc({ size: 1024, blue: BLUE_DARK, gold: GOLD_DARK, scale: 0.62 }),
	join(MOBILE, "splash-icon-dark.png"),
);
note(join(MOBILE, "splash-icon-dark.png"), "1024, transparent, dark pair");

// ------------------------------------------------- artwork carrying the name
// BRAND RULE: where the mark stands alone as a graphic, the wordmark is set as
// plain "islam.se" text. The mark-as-full-stop is an INLINE device (mast, palette,
// share-card brand line) — using both in one lockup shows the mark twice.
const fontDir = join(process.cwd(), "scripts/fonts");
const semibold = readFileSync(join(fontDir, "SourceSans3-SemiBold.ttf"));
const italic = readFileSync(join(fontDir, "Literata-RegularItalic.ttf"));
// tokens.css --color-text / --color-muted (light) — change both together.
const INK = "#1a1914";
const MUTED = "#6c6357";

const node = (type, style, children) => ({ type, props: { style, children } });

/** Standalone mark as a satori node (nested rounded divs — satori has no <circle>). */
function markNode(d) {
	const core = d * RATIO;
	return node(
		"div",
		{
			display: "flex",
			alignItems: "center",
			justifyContent: "center",
			width: d,
			height: d,
			borderRadius: d,
			backgroundColor: BLUE,
		},
		[
			node(
				"div",
				{ display: "flex", width: core, height: core, borderRadius: core, backgroundColor: GOLD },
				[],
			),
		],
	);
}

async function card({ width, height, mark, wordSize, wordGap, extra, out, jpeg }) {
	const svg = await satori(
		node(
			"div",
			{
				width,
				height,
				display: "flex",
				flexDirection: "column",
				alignItems: "center",
				justifyContent: "center",
				backgroundColor: CREAM,
				fontFamily: "Source Sans 3",
			},
			[
				markNode(mark),
				node(
					"div",
					{
						display: "flex",
						marginTop: wordGap,
						fontSize: wordSize,
						fontWeight: 600,
						letterSpacing: wordSize * 0.14,
						color: INK,
					},
					"ISLAM.SE",
				),
				...extra,
			],
		),
		{
			width,
			height,
			fonts: [
				{ name: "Source Sans 3", data: semibold, weight: 600, style: "normal" },
				{ name: "Literata", data: italic, weight: 400, style: "italic" },
			],
		},
	);
	await png(svg, out, { jpeg });
	return out;
}

await card({
	width: 1200,
	height: 630,
	mark: 150,
	wordSize: 56,
	wordGap: 44,
	extra: [
		node(
			"div",
			{
				display: "flex",
				marginTop: 22,
				fontFamily: "Literata",
				fontStyle: "italic",
				fontSize: 30,
				color: MUTED,
			},
			"Islam på svenska, förklarad utifrån källorna.",
		),
	],
	out: join(WEB, "og-default.png"),
});
note(join(WEB, "og-default.png"), "1200×630 fallback share card");

// Apple shows podcast artwork as small as 55px, so the name has to be on it.
await card({
	width: 3000,
	height: 3000,
	mark: 1180,
	wordSize: 260,
	wordGap: 210,
	extra: [
		node(
			"div",
			{
				display: "flex",
				marginTop: 70,
				fontSize: 96,
				fontWeight: 600,
				letterSpacing: 26,
				color: MUTED,
			},
			"ESSÄER, INLÄSTA",
		),
	],
	out: join(WEB, "podcast-cover.jpg"),
	jpeg: true,
});
note(join(WEB, "podcast-cover.jpg"), "3000×3000 podcast artwork");

console.log(`Brand assets regenerated:\n${done.join("\n")}`);
