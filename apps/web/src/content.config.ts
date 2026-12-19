import { defineCollection } from "astro:content";
import { file, glob, type Loader } from "astro/loaders";
import { z } from "astro/zod";
import { AMNE_NAMES } from "./lib/amnen";
import { headlines } from "./lib/headlines";
import { TRADITION_KEYS } from "./lib/traditions";

// Shapes the answer and pillar pages share: a FAQ pair, and a source with its address.
const faqItem = z.object({ q: z.string(), a: z.string() });
const source = z.object({ name: z.string(), url: z.url().optional() });

// Apply the same title before Astro caches each entry, including for feeds,
// search, social cards and related links. Keep the original collection IDs.
function manuscripts(base: string): Loader {
	const source = glob({ pattern: "**/*.md", base });
	return {
		...source,
		load(context) {
			const revision = context.generateDigest(JSON.stringify([...headlines]));
			return source.load({
				...context,
				generateDigest: (content) => context.generateDigest({ revision, content }),
				parseData(entry) {
					const original = entry.data.title;
					const title = typeof original === "string" && headlines.get(original);
					return context.parseData(title ? { ...entry, data: { ...entry.data, title } } : entry);
				},
			});
		},
	};
}

const articles = defineCollection({
	loader: manuscripts("../../data/articles"),
	schema: z.object({
		title: z.string(),
		// ISO-validated but kept as a string: templates pass it straight to
		// datetime attrs/JSON-LD, and a malformed pipeline timestamp should
		// fail the build rather than silently mis-sort the essay list.
		publishedAt: z.iso.datetime(),
		// Set ONLY on a genuine later revision (a metadata stamp — never an LLM
		// rewrite). Surfaces as schema.org dateModified + a quiet "Uppdaterad"
		// line; freshness lifts AI-citation odds. Absent on never-revised essays.
		updatedAt: z.iso.datetime().optional(),
		wordCount: z.number(),
		// Doubles as the visible deck on every card and index row, so it is written
		// for the page, not for Google — the corpus median is ~270 characters.
		description: z.string(),
		// The <meta name="description"> when the deck above is too long to survive
		// the ~155-character SERP truncation. Optional and additive: nothing visible
		// changes, and an essay without one keeps using `description` as before.
		// Authored, never auto-truncated — a clipped literary sentence reads worse
		// in a result than a whole plainer one.
		seoDescription: z.string().optional(),
		// Image-specific alt text for the hero photo (the essay's own original
		// photography). Describes WHAT THE IMAGE SHOWS — the single highest-impact
		// image-SEO signal — not the headline. Falls back to the title when absent.
		imageAlt: z.string().optional(),
		// One short, literary Swedish line shown as a visible <figcaption> under the
		// hero. Descriptive only — never a photographer credit (attribution lives in
		// the ImageObject structured data, never in visible page copy).
		imageCaption: z.string().optional(),
		// The hero is a documentary photograph by a named photographer, credited in the
		// essay's first note (»Bilden överst: …«), and not a picture made for the essay.
		// It is shown as it was taken: EssayImage leaves the site's tonal wash off it.
		imageDocumentary: z.boolean().optional(),
		// Sentences of the essay's own prose, verbatim, lifted out as display pull quotes
		// on the web page (rehype-pull-quote). Never a Koran verse or a hadith.
		pullquotes: z.array(z.string().max(180)).max(3).optional(),
		audioFile: z.string().optional(),
		audioDuration: z.number().optional(),
		// Ämne (primary category). Order is the canonical da'wah sequence — see
		// islam-se-frontpage-plan.md §6. Optional so a freshly produced essay
		// can't break the build before it is assigned.
		category: z.enum(AMNE_NAMES).optional(),
	}),
});

// Trådar — editorially curated arcs of essays (§6, §13.6). Net-new authored
// data referencing essay slugs; the essay files stay untouched.
const tradar = defineCollection({
	loader: file("src/content/tradar/tradar.json"),
	schema: z.object({
		title: z.string(),
		framing: z.string(),
		essays: z.array(z.string()),
		// Describes the bespoke art at src/assets/images/tradar/<id>.webp. Optional
		// because a thread without art renders as text; see lib/tradar.ts.
		imageAlt: z.string().optional(),
	}),
});

// Tänkare — recurring interlocutors (§6, §13.7). Membership is DERIVED from the
// corpus at build time: `match` holds the distinctive spelling(s) of the name as
// the essays write it (diacritics included), and src/lib/tankare.ts collects
// every essay whose body contains one. Only the framing prose is authored, so
// the lists can never silently drift as essays are added or removed. Two facing
// traditions: the classical Sunni canon and the Swedish/Western voices.
const tankare = defineCollection({
	loader: file("src/content/tankare/tankare.json"),
	schema: z.object({
		name: z.string(),
		slug: z.string(),
		tradition: z.enum(TRADITION_KEYS),
		framing: z.string(),
		// Case-insensitive substring(s) matched against essay bodies; diacritics
		// are kept so "Linné" never matches "linne" (linen) and "Ghazālī" never
		// matches the poem "ghazal". Verified to reproduce the prior hand-curated
		// lists exactly across the whole corpus.
		match: z.array(z.string()).min(1),
		// Authoritative external identities for this real, canonical figure
		// (Swedish Wikipedia + Wikidata Q-id). Emitted as schema.org `sameAs` on
		// the thinker's Person node so LLMs ground our page to the global entity.
		sameAs: z.array(z.url()).optional(),
	}),
});

// Svar — SEO reference / Q&A pages (NOT essays). A separate collection from
// `articles`, so these never surface on the front page, the essay archive, or the
// RSS feed (all of which read `getArticles()`). Their job is to recover the search
// rankings the old WordPress reference URLs still hold (Search Console, 2026-06):
// the dead legacy URLs 301 here, and Google finds real, on-topic content again.
// Fiqh rulings are grounded in al-ibadah.com (Athari/Sunni) and the Qurʾān.
const svar = defineCollection({
	loader: manuscripts("../../data/svar"),
	schema: z.object({
		title: z.string(),
		// The primary question this page answers, in the user's words — drives the
		// QAPage/FAQ schema and should mirror a real high-volume search query.
		question: z.string(),
		description: z.string(),
		publishedAt: z.iso.datetime(),
		updatedAt: z.iso.datetime().optional(),
		// Target search queries (our reference only; not rendered) — keeps each
		// article honest about which keywords it must actually cover in the body.
		keywords: z.array(z.string()).optional(),
		// Extra Q&A pairs → FAQPage schema + an on-page "Vanliga frågor" block.
		faq: z.array(faqItem).optional(),
		// Attribution / further reading. al-ibadah.com links carry the fiqh weight.
		sources: z.array(source).optional(),
		// Slugs of related svar pages, for internal linking / crawl depth.
		related: z.array(z.string()).optional(),
		// Slugs of essays this answer page should point readers to ("Läs vidare").
		// Curated, cross-silo: lets a high-traffic /svar/ page pass authority into the
		// essay corpus and deepen the reader path. Validated against the essay list at
		// build time (a stale slug fails the build), so it can never silently rot.
		essays: z.array(z.string()).optional(),
	}),
});

// Fordjupning — encyclopedic pillar pages (2 800–4 500 words) on the broad topic term,
// sitting above the short /svar/ answer pages that keep the question intent.
// ⚠️ Every field the route renders is REQUIRED here, unlike `svar` — the template has
// no fallbacks, and a pillar page missing its TOC sources or entity anchor is not a
// pillar page. The producer's schema is stricter still (min lengths, min counts).
const fordjupning = defineCollection({
	loader: manuscripts("../../data/fordjupning"),
	schema: z.object({
		title: z.string(),
		// The head entity in its bare form ("Hijab") — the H1 and schema.org about.name.
		// Distinct from `title`, which carries the SERP framing.
		term: z.string(),
		description: z.string(),
		seoDescription: z.string().optional(),
		// One line for a card or an index row — far shorter than either description.
		// Optional here so a page missing it still builds; the producer requires it.
		blurb: z.string().optional(),
		publishedAt: z.iso.datetime(),
		updatedAt: z.iso.datetime().optional(),
		keywords: z.array(z.string()),
		// Grounds the page to the global entity (Wikidata + Wikipedia) via schema.org
		// sameAs. Per-topic — distinct from Organization.sameAs in lib/jsonld.ts.
		about: z.object({
			name: z.string(),
			sameAs: z.array(z.url()),
		}),
		faq: z.array(faqItem),
		sources: z.array(source),
		// Slugs of the /svar/ answer pages this pillar sits above. Validated at build.
		related: z.array(z.string()).default([]),
		essays: z.array(z.string()).default([]),
		imageAlt: z.string().optional(),
		imageCaption: z.string().optional(),
		// Essay slug whose hero this page borrows until it gets bespoke art at
		// src/assets/images/fordjupning/<slug>.webp. See lib/fordjupning.ts — the art
		// file always wins, so this line can stay as the fallback.
		heroEssay: z.string().optional(),
	}),
});

export const collections = { articles, tradar, tankare, svar, fordjupning };
