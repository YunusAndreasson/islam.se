import { plainText } from "./anchor.ts";

/** The subjects the site's schema knows (apps/web/src/lib/amnen.ts). */
export const CATEGORIES = [
	"Skapelsen",
	"Koranen",
	"Själen",
	"Rättvisa",
	"Samhälle",
	"Livsfrågor",
	"Norden",
] as const;

/** The finished file as data/articles holds it, built from one version and one cover. */
export interface ArticleParts {
	title: string;
	description: string;
	body: string;
	category: string;
	publishedAt: string;
	/** Set only when a published essay is corrected. */
	updatedAt?: string;
	imageAlt: string;
	imageCaption: string;
}

/** What went out besides the text, as one line: it tells whether anything has changed since. */
export const sent = (e: { slug: string | null; category: string | null; coverId: number | null }) =>
	[e.slug, e.category, e.coverId].join(" ");

/** Running words as ArticlePublisher counts them: no notes, fences, marks or link addresses. */
function countWords(body: string): number {
	return (
		body
			.replace(/```[\s\S]*?```/g, "")
			.replace(/`[^`]+`/g, "")
			.replace(/^\[\^\d+\]:.*$/gm, "")
			.replace(/\[\^[^\]]+\]/g, "")
			.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
			.replace(/[#*_~>\-|]/g, " ")
			.match(/\S+/g)?.length ?? 0
	);
}

export function slugify(title: string): string {
	return title
		.toLowerCase()
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(/[ʿʾ’']/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 70)
		.replace(/-$/, "");
}

/** Straight quotes in a frontmatter string never meet the site's typography, so set »…« here. */
const swedishQuotes = (text: string) => text.replace(/["“”]([^"“”]*)["“”]/g, "»$1«");

export function buildArticle(parts: ArticleParts): string {
	const field = (key: string, value: string) => `${key}: ${JSON.stringify(value)}`;
	return [
		"---",
		field("title", swedishQuotes(parts.title)),
		field("publishedAt", parts.publishedAt),
		...(parts.updatedAt ? [field("updatedAt", parts.updatedAt)] : []),
		`wordCount: ${countWords(parts.body)}`,
		field("description", swedishQuotes(parts.description)),
		field("category", parts.category),
		field("imageAlt", swedishQuotes(parts.imageAlt)),
		field("imageCaption", swedishQuotes(parts.imageCaption)),
		"---",
		`${parts.body.trim()}\n`,
	].join("\n");
}

/** The text without its headline, which the page sets itself, and without gaps left by a cut. */
export function cleanBody(body: string): string {
	const parts = body.trim().split(/(^```[\s\S]*?^```$)/m);
	const text = parts.map((p, i) => (i % 2 ? p : p.replace(/\n[ \t]*(?:\n[ \t]*){2,}/g, "\n\n")));
	return text
		.join("")
		.replace(/^# [^\n]*\n+/, "")
		.replace(/^(\[\^[^\]]+\]:.*)\n\s*\n(?=\[\^[^\]]+\]:)/gm, "$1\n")
		.trim();
}

/** Markup the site would pass straight through to readers. Essays are plain Markdown. */
export function rawHtml(body: string): string[] {
	const text = body.replace(/```[\s\S]*?```/g, "").replace(/`[^`]*`/g, "");
	const tags = [...text.matchAll(/<\/?[a-z!][^>\n]*>/gi)]
		.map((m) => m[0])
		.filter((tag) => !/^<https?:/i.test(tag));
	const links = [...text.matchAll(/\]\(\s*((?:javascript|data|vbscript):[^)]*)\)/gi)].map(
		(m) => m[1] ?? "",
	);
	return [...tags, ...links];
}

/** Reading time in minutes, at a pace that leaves room for thinking. */
export const minutes = (body: string) =>
	Math.max(1, Math.round(countWords(plainText(body).text) / 180));
