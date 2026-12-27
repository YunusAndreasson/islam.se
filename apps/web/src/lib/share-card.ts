import type { CollectionEntry } from "astro:content";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ImageMetadata } from "astro";
import sharp from "sharp";
import { resolveHero } from "./fordjupning";
import { IMAGE_CREDITS, type ImageCredit, inlineFigures } from "./image-credits";
import { type OgInput, WHOLE_IMAGE_BOX } from "./og";
import { ogEndpoint } from "./og-endpoints";
import { svarBild } from "./svar-bild";
import { threadArt } from "./tradar";

// THE SHARE CARDS of the answers, the fördjupningar and the essay series: what a link shows
// in a chat or a feed. A page with a picture is shared with it, as an essay always was: its
// own picture, or else the first photograph set in the text. Only a page with neither gets
// the text card. Page and card endpoint read the same function here, so the address in the
// page's og:image always names the card that is built.

/** Every picture that can stand on a card, from the imported asset to its file. Keyed by the
 *  object, never by its `.src`: reading `.src` tells Astro the original is published, and
 *  dist/ would carry them all. */
const FILES: ReadonlyMap<ImageMetadata, string> = new Map(
	Object.entries(
		import.meta.glob<{ default: ImageMetadata }>(
			["../assets/images/*.webp", "../assets/images/{fakta,fordjupning,svar,tradar}/*.webp"],
			{ eager: true },
		),
	).map(([path, mod]) => [mod.default, path.replace("../assets/images/", "")]),
);

interface SharePhoto {
	/** Under src/assets/images/. */
	file: string;
	alt: string;
	credit?: string;
	/** Shown whole beside the words, never cut or written over. */
	whole?: boolean;
}

/** Pictures the automatic crop fails, looked at one by one (2026-12-27). »whole«: the new
 *  moon stands in the corner the crop takes away. »south«: the person sits low, under the
 *  title, unless the picture's foot is kept. */
const CROP: Readonly<Record<string, "whole" | "south">> = {
	"inline/nymane-over-manama-2006.webp": "whole",
	"svar/vad-sager-islam-om-livet-efter-doden.webp": "south",
	"tradar/maskinen-och-manniskan.webp": "south",
};

export interface ShareCard {
	kicker: string;
	title: string;
	framing: string;
	photo?: SharePhoto;
	/** Names every input that changes the picture: the og-cache key. */
	key: string;
	/** The page's og:image, with the key's hash. Facebook and WhatsApp keep a card by its
	 *  address and never look at the file again, so a new picture needs a new address. */
	href: string;
	alt: string;
}

const imagePath = (file: string) => join(process.cwd(), "src/assets/images", file);
const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** »Foto: Kenneth C. Zirkel / Wikimedia Commons, CC BY-SA 4.0«. The card travels without
 *  its page, so a licence that asks for the maker's name is met on the card itself. */
function cardCredit(credit: ImageCredit): string | undefined {
	return credit.licence.startsWith("CC BY")
		? `${credit.kind}: ${credit.by}, ${credit.licence}`
		: undefined;
}

function ownPhoto(image: ImageMetadata | undefined, alt = ""): SharePhoto | undefined {
	if (!image) return undefined;
	const file = FILES.get(image);
	if (!file) throw new Error("share-card.ts: a page's picture is in none of the globbed folders.");
	return { file, alt };
}

/** The first photograph in the text. The plates in egna/ are drawings with small labels, made
 *  to be read whole, and are passed over. */
function firstPhotograph(body: string | undefined): SharePhoto | undefined {
	const figure = inlineFigures(body ?? "").find(({ key }) => key.startsWith("inline/"));
	if (!figure) return undefined;
	const registered = IMAGE_CREDITS[figure.key];
	const credit = registered && cardCredit(registered);
	const file = `${figure.key}.webp`;
	return {
		file,
		alt: figure.alt,
		...(credit ? { credit } : {}),
		// »Bild« is the registry's word for a reproduction: here always a written page.
		...(registered?.kind === "Bild" || CROP[file] === "whole" ? { whole: true } : {}),
	};
}

function shareCard(
	path: string,
	text: { kicker: string; title: string; framing: string },
	photo: SharePhoto | undefined,
): ShareCard {
	const picture = photo
		? [
				photo.credit ?? "",
				photo.whole ? "whole" : (CROP[photo.file] ?? ""),
				digest(readFileSync(imagePath(photo.file))),
			]
		: [];
	const key = [path, text.kicker, text.title, text.framing, ...picture].join("|");
	return {
		...text,
		...(photo ? { photo } : {}),
		key,
		href: `${path}og.png?v=${digest(key).slice(0, 8)}`,
		alt: photo?.alt || text.title,
	};
}

export async function svarCard(entry: CollectionEntry<"svar">): Promise<ShareCard> {
	const bild = await svarBild(entry.id);
	return shareCard(
		`/svar/${entry.id}/`,
		{ kicker: "Frågor och svar", title: entry.data.title, framing: entry.data.description },
		ownPhoto(bild?.image, bild?.alt) ?? firstPhotograph(entry.body),
	);
}

export async function fordjupningCard(entry: CollectionEntry<"fordjupning">): Promise<ShareCard> {
	const hero = await resolveHero(entry);
	return shareCard(
		`/fordjupning/${entry.id}/`,
		{
			kicker: "Fördjupning",
			title: entry.data.title,
			framing: entry.data.blurb ?? entry.data.description,
		},
		ownPhoto(hero?.src ?? hero?.article?.heroImage, hero?.alt) ?? firstPhotograph(entry.body),
	);
}

export function tradCard(entry: CollectionEntry<"tradar">): ShareCard {
	return shareCard(
		`/tradar/${entry.id}/`,
		{ kicker: "Essäserie", title: entry.data.title, framing: entry.data.framing },
		ownPhoto(threadArt(entry.id), entry.data.imageAlt),
	);
}

async function ogInput({ kicker, title, framing, photo }: ShareCard): Promise<OgInput> {
	if (!photo) return { kicker, title, framing };
	const words = {
		kicker,
		title,
		framing,
		...(photo.credit === undefined ? {} : { credit: photo.credit }),
	};
	const source = sharp(readFileSync(imagePath(photo.file)));
	if (photo.whole) {
		const { data, info } = await source
			.resize({ ...WHOLE_IMAGE_BOX, fit: "inside" })
			.jpeg({ quality: 88 })
			.toBuffer({ resolveWithObject: true });
		return { ...words, wholeImage: { jpeg: data, width: info.width, height: info.height } };
	}
	const bgImage = await source
		.resize(1200, 630, {
			fit: "cover",
			position: CROP[photo.file] === "south" ? "south" : "attention",
		})
		.jpeg({ quality: 80 })
		.toBuffer();
	return { ...words, bgImage };
}

/** The GET handler of an og.png.ts whose getStaticPaths hands over `{ card }`. */
export const shareCardEndpoint = ogEndpoint<{ card: ShareCard }>(
	({ card }) => ogInput(card),
	({ card }) => card.key,
);
