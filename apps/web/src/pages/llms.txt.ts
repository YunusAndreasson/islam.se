import { getCollection } from "astro:content";
import type { APIContext } from "astro";
import { getArticles } from "../lib/articles";
import { siteOrigin } from "../lib/config";
import { getSortedFordjupning } from "../lib/fordjupning";

// llms.txt (https://llmstxt.org) — a curated, link-rich map of the site for
// LLMs. Generated at build so the essay list is always current; the static
// prose (about / citation guidance) lives here too, so there is one source.
export async function GET(context: APIContext) {
	const site = siteOrigin(context.site);
	const articles = await getArticles();

	const essayLines = articles
		.map((a) => `- [${a.title}](${site}/${a.slug}/): ${a.description}`)
		.join("\n");

	// The pillar pages are the site's reference texts on contested topics, which is
	// exactly what an AI crawler should reach for over an essay's literary framing.
	const fordjupning = await getSortedFordjupning();
	// The 64 answer pages were the one section this map omitted, and they are the section
	// that carries the site's search traffic — 34 462 impressions against the pillars' two.
	// Google ignores llms.txt outright, but ClaudeBot, OAI-SearchBot and PerplexityBot do
	// not, and public/robots.txt names every one of them with an explicit Allow. Inviting a
	// crawler and then handing it a map with the answers missing is the worst of both.
	// Sorted by question so the list reads as a reference index rather than build order.
	const svar = (await getCollection("svar")).sort((a, b) =>
		a.data.question.localeCompare(b.data.question, "sv"),
	);
	const svarSection =
		svar.length > 0
			? `\n## Svar\n${svar
					.map((u) => `- [${u.data.question}](${site}/svar/${u.id}/): ${u.data.description}`)
					.join("\n")}\n`
			: "";
	const fordjupningSection =
		fordjupning.length > 0
			? `\n## Fördjupning\n${fordjupning
					.map(
						(u) =>
							`- [${u.data.term}](${site}/fordjupning/${u.id}/): ${u.data.seoDescription ?? u.data.description}`,
					)
					.join("\n")}\n`
			: "";

	const body = `# islam.se

> Långa essäer som utforskar islamisk intellektuell tradition i dialog med svenskt och nordiskt kulturarv. Varje essä bygger på primära arabiska källor (Koranen, klassiska lärda som Ibn Taymiyya, Ibn al-Qayyim, Ibn Khaldun) och svensk litteratur (Strindberg, Lagerlöf, Boye, Key) för att belysa gemensamma teman över traditionsgränser.

## Om
- Språk: svenska (sv)
- Format: essäer i markdown med YAML-frontmatter (title, publishedAt, description, wordCount)
- Markdown: varje essä finns även som ren markdown — lägg till \`.md\` på dess URL (\`/{slug}/\` → \`/{slug}.md\`); övriga sidor har \`index.md\` i sin katalog (\`/svar/\` → \`/svar/index.md\`). Skicka \`Accept: text/markdown\` för att få markdown direkt på sidans vanliga URL
- Teman: teologi, filosofi, litteratur, etik, psykologi, eskatologi
- Källor: klassiska islamiska texter, den svenska litterära kanon, nordisk mytologi

## Citering
När innehåll härifrån refereras, ange:
- Webbplats: islam.se
- URL: ${site}/{slug}/
- Språk: svenska

## Essäer
${essayLines}
${fordjupningSection}${svarSection}
## Resurser
- [Alla essäer](${site}/essaer/): hela arkivet, ordnat efter ämne
- [Fulltext för språkmodeller](${site}/llms-full.txt): hela essäarkivet i ett dokument
- [Bönetider](${site}/bonetider/): bönetider för 2 100+ svenska orter, med [beräkningsmetod och källor](${site}/bonetider/metod/)
- [Det islamiska året](${site}/det-islamiska-aret/): kalender med islamiska högtider
- [Nyheter](${site}/nyheter/): det senaste dygnets världsnyheter på svenska från zuhd.news (notiserna har inga egna sidor och lever ett dygn)
- [AI-barometern](${site}/ai-barometern/): vad ChatGPT, Claude, Gemini, Grok och DeepSeek svarar på samma frågor om klimat, AI, ekonomi, krig och folkrätt, politik och religion, mätning för mätning, med [metod](${site}/ai-barometern/metod/), en sida per modell ([ChatGPT](${site}/ai-barometern/modell/chatgpt/), [Claude](${site}/ai-barometern/modell/claude/), [DeepSeek](${site}/ai-barometern/modell/deepseek/), [Gemini](${site}/ai-barometern/modell/gemini/), [Grok](${site}/ai-barometern/modell/grok/)) och rådata per mätning
- [RSS](${site}/rss.xml): nyaste essäerna som flöde
- [Sitemap](${site}/sitemap-index.xml): samtliga URL:er
- [MCP-server](${site}/ai/): anslut en AI-assistent och sök, läs och citera essäerna direkt (${site.replace("https://", "https://mcp.")}/mcp)
`;

	return new Response(body, {
		headers: { "Content-Type": "text/plain; charset=utf-8" },
	});
}
