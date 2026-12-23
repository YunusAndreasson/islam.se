import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type PublishedEssay, readPublishedEssays } from "@islam-se/orchestrator";
import Database from "better-sqlite3";
import { dataDir } from "../db/client.ts";
import { comingDates } from "../desk/calendar.ts";
import { appRoot, articlesDir } from "./paths.ts";

/** Quoted in 44 of the first 80 essays. An idea may still use them; it does not start there. */
const WORN = /ابن تيمية|ابن القيم|taymiyya|qayyim/i;

interface Passage {
	title: string;
	author: string;
	chapter: string | null;
	text: string;
	id: number;
}

/**
 * Passages drawn by book and not by page, so that a thirty-volume work has the same chance
 * as a short treatise.
 */
export function randomPassages(count: number, languages: string[]): string[] {
	const path = join(appRoot, "data/books.db");
	if (!existsSync(path)) return [];
	const books = new Database(path, { readonly: true });
	try {
		const all = books
			.prepare(
				`select id, title, author from books where language in (${languages.map(() => "?").join(",")}) order by random()`,
			)
			.all(...languages) as Array<{ id: number; title: string; author: string }>;
		const pick = books.prepare(
			`select p.id, p.text, c.title as chapter from passages p left join chapters c on c.id = p.chapter_id
			 where p.book_id = ? and length(p.text) > 400 order by random() limit 1`,
		);
		const out: Passage[] = [];
		for (const book of all) {
			if (out.length === count) break;
			if (WORN.test(book.author)) continue;
			const p = pick.get(book.id) as
				| { id: number; text: string; chapter: string | null }
				| undefined;
			if (p) out.push({ ...p, title: book.title, author: book.author });
		}
		return out.map(
			(p) =>
				`[passage ${p.id}] ${p.author}, ${p.title}${p.chapter ? `, ${p.chapter}` : ""}\n${p.text.replace(/~~/g, "").replace(/\s+/g, " ").slice(0, 900)}`,
		);
	} finally {
		books.close();
	}
}

const meta = (essay: PublishedEssay, key: string) =>
	new RegExp(`^${key}:\\s*"?(.*?)"?\\s*$`, "m").exec(essay.text.slice(0, 3000))?.[1] ?? "";

/** Every published essay in a line or two: enough to see what has been said, and link to it. */
export function essayIndex(): string {
	return readPublishedEssays(articlesDir())
		.sort((a, b) => meta(b, "publishedAt").localeCompare(meta(a, "publishedAt")))
		.map(
			(e) =>
				`- ${e.slug} (${meta(e, "publishedAt").slice(0, 10)}) »${e.title}«: ${meta(e, "description")}`,
		)
		.join("\n");
}

/** Whole essays by slug, for the steps that must know what they said. */
export function essaysInFull(slugs: string[], max = 4): string {
	const all = new Map(readPublishedEssays(articlesDir()).map((e) => [e.slug, e]));
	return [...new Set(slugs)]
		.flatMap((slug) => all.get(slug) ?? [])
		.slice(0, max)
		.map((e) => `<essay slug="${e.slug}">\n${e.text}\n</essay>`)
		.join("\n\n");
}

/** Reader corrections and search queries, when someone has put them in the data folder. */
function supplied(name: string): string {
	const path = join(dataDir(), "seeds", name);
	return existsSync(path) ? readFileSync(path, "utf8").trim() : "";
}

export interface Direction {
	key: string;
	/** Given to the model as <direction>. */
	brief: string;
	seeds: () => string;
	/** Which model proposes. Astra gets the ones that need no searching. */
	by: "claude" | "astra";
	web: boolean;
}

export function directions(now = Date.now()): Direction[] {
	const essays = () => readPublishedEssays(articlesDir());
	return [
		{
			key: "sources",
			brief:
				"Start from the classical passages supplied as seeds. Look for the case, the person or the ruling in them that a Swedish reader has never met, and that says something about life here now. Read around a passage before you build on it.",
			seeds: () => randomPassages(14, ["ar", "en"]).join("\n\n"),
			by: "claude",
			web: true,
		},
		{
			key: "archive",
			brief:
				"Start from something in Sweden's own past that can be opened today: a protocol, a diary, a letter, a law, a newspaper page, a work of literature. It should meet Islam or Muslims without being forced to. The Swedish passages are a start; search for better ones.",
			seeds: () => randomPassages(8, ["sv"]).join("\n\n"),
			by: "claude",
			web: true,
		},
		{
			key: "sweden-now",
			brief:
				"Start from a dated fact about Sweden now: a decision, a figure, a report, a case, or one of the coming dates. The essay should still be worth reading in two years. Reader corrections and search queries, when supplied, show what people actually ask.",
			seeds: () =>
				[
					`Coming dates:\n${comingDates(now)
						.map((d) => `- ${d.date}: ${d.what}`)
						.join("\n")}`,
					supplied("corrections.md"),
					supplied("queries.md"),
				]
					.filter(Boolean)
					.join("\n\n"),
			by: "claude",
			web: true,
		},
		{
			key: "ourselves",
			brief:
				"Start from something Muslims in Sweden do, take for granted or avoid talking about: how children are raised, how money is used, how mosques are run, how disagreement is handled, how the old and the sick are cared for, what young people are told. Challenge it from inside the tradition, with a source that surprises. Accuse no named organisation or living person.",
			seeds: () =>
				"Subjects no essay has taken up: ageing parents and home care; conscription and loyalty; revenge and blood money in gang violence; gambling and the state's own betting company; compulsory care of children (LVU) and the orphan; organ donation and assisted conception; women as teachers of hadith; Muslims who wrong Muslims; Sweden's Muslims in 2050.",
			by: "claude",
			web: true,
		},
		{
			key: "open-threads",
			brief:
				"Start from an earlier essay that left a question open, met an objection it did not answer, or said something that calls for the opposite case. Name the essay and the passage. The new idea must stand on its own for a reader who has not read the first.",
			seeds: () =>
				essays()
					.sort((a, b) => meta(b, "publishedAt").localeCompare(meta(a, "publishedAt")))
					.slice(0, 24)
					.map((e) => {
						const body =
							e.text
								.split(/^---$/m)
								.slice(2)
								.join("---")
								.split(/^\[\^1\]:/m)[0] ?? "";
						return `[${e.slug}] »${e.title}«, the last part:\n${body.trim().slice(-1400)}`;
					})
					.join("\n\n"),
			by: "astra",
			web: false,
		},
	];
}
