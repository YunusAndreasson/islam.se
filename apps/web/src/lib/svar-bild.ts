import { getCollection } from "astro:content";
import type { ImageMetadata } from "astro";
import { type Article, getArticles } from "./articles";
import { FAKTA_ART, FAKTA_IMAGE_BY_SVAR } from "./fakta";
import { resolveHero } from "./fordjupning";
import { SVAR_BILD } from "./svar";

/** An answer's photograph. One lookup for the index's cards and the answer's own page, so
 *  a question looks like itself in both places and the picture can travel between them
 *  (scripts/cover-transition.ts). */
export interface SvarBild {
	/** The file, for a caller that sets one picture. */
	image: ImageMetadata;
	/** Bespoke art, or … */
	src?: ImageMetadata;
	/** … the essay whose cover is borrowed, with its phone crop. */
	article?: Article;
	/** What the picture shows; empty where nobody has written it. */
	alt: string;
	caption?: string;
}

const EGNA = import.meta.glob<{ default: ImageMetadata }>("../assets/images/svar/*.webp", {
	eager: true,
});

/** The picture made for this answer alone, if it has one. The image sitemap lists only
 *  these: a borrowed picture belongs to the page it was borrowed from. */
export function egenSvarBild(id: string): ImageMetadata | undefined {
	return EGNA[`../assets/images/svar/${id}.webp`]?.default;
}

async function essayBild(id: string, slug: string): Promise<SvarBild> {
	const article = (await getArticles()).find((a) => a.slug === slug);
	if (!article?.heroImage) {
		throw new Error(
			`The answer "${id}" borrows its picture from the essay "${slug}", which has none.`,
		);
	}
	return { image: article.heroImage, article, alt: article.imageAlt ?? "" };
}

/** The photograph of an answer, or null for the many that have none. Throws on a borrow
 *  that names no picture: a silent miss would only look like an answer without one. */
export async function svarBild(id: string): Promise<SvarBild | null> {
	const art = FAKTA_ART.get(id);
	if (art) return { image: art, src: art, alt: "" };
	const faktaEssay = FAKTA_IMAGE_BY_SVAR.get(id);
	if (faktaEssay) return essayBild(id, faktaEssay);

	const borrow = SVAR_BILD.get(id);
	if (!borrow) return null;
	if ("alt" in borrow) {
		const own = egenSvarBild(id);
		if (!own) throw new Error(`The answer "${id}" has no picture in assets/images/svar/.`);
		return { image: own, src: own, alt: borrow.alt };
	}
	if ("essay" in borrow) return essayBild(id, borrow.essay);

	const page = (await getCollection("fordjupning")).find((f) => f.id === borrow.fordjupning);
	const hero = page && (await resolveHero(page));
	const image = hero?.src ?? hero?.article?.heroImage;
	if (!(hero && image)) {
		throw new Error(
			`The answer "${id}" borrows its picture from fordjupning/${borrow.fordjupning}.md, which has none.`,
		);
	}
	return { image, ...hero };
}
