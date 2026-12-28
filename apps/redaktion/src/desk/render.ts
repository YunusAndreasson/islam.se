import { Marked } from "marked";
import { setQuotes } from "./anchor.ts";

/**
 * The essay as the reading room shows it: the site's typography, without its build. Model
 * text never becomes markup here. HTML in it is shown as text, and a link must lead to a
 * web address or a page on the site.
 */

const escapeHtml = (text: string) =>
	text.replace(
		/[&<>"]/g,
		(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
	);

const safeLink = (href: string) => /^(https?:\/\/|\/(?!\/)|#)/.test(href);

export interface Note {
	id: string;
	html: string;
}

export function renderEssay(body: string): { html: string; notes: Note[] } {
	const order: string[] = [];
	const definitions = new Map<string, string>();
	const text = body.replace(
		/^\[\^([^\]]+)\]:[ \t]*((?:.+(?:\n(?!\[\^|\n).+)*))/gm,
		(_, id: string, note: string) => {
			definitions.set(id, note);
			return "";
		},
	);
	const marked = new Marked({
		gfm: true,
		extensions: [
			{
				name: "footnote",
				level: "inline",
				start: (src: string) => src.indexOf("[^"),
				tokenizer(src: string) {
					const m = /^\[\^([^\]]+)\]/.exec(src);
					return m ? { type: "footnote", raw: m[0], id: m[1] } : undefined;
				},
				renderer(token) {
					const id = String(token.id);
					if (!order.includes(id)) order.push(id);
					const n = order.indexOf(id) + 1;
					return `<sup class="fn"><a href="#note-${n}">${n}</a></sup>`;
				},
			},
		],
		renderer: {
			html: ({ text: raw }) => escapeHtml(raw),
			link({ href, tokens }) {
				const label = this.parser.parseInline(tokens);
				if (!safeLink(href)) return label;
				const to = href.startsWith("/") ? `https://islam.se${href}` : href;
				return `<a href="${escapeHtml(to)}" target="_blank" rel="noreferrer">${label}</a>`;
			},
			// Pictures in the text are drawn by the site; here their place is enough.
			image: ({ text: alt }) => `<span class="picture">${escapeHtml(alt)}</span>`,
			code({ text: code, lang }) {
				return `<pre data-lang="${escapeHtml(lang ?? "")}"><code>${escapeHtml(code)}</code></pre>`;
			},
		},
	});
	const paragraphQuotes = (md: string) =>
		md
			.split(/(```[\s\S]*?```)/)
			.map((part, i) =>
				i % 2
					? part
					: part
							.split(/(\n\s*\n)/)
							.map(quotesOutsideLinks)
							.join(""),
			)
			.join("");
	const html = marked.parse(paragraphQuotes(text), { async: false });
	const notes = order.map((id) => ({
		id,
		html: marked.parseInline(quotesOutsideLinks(definitions.get(id) ?? "This note has no text."), {
			async: false,
		}),
	}));
	return { html, notes };
}

/** Leave the quotes in a link's title alone: they are syntax. */
const quotesOutsideLinks = (text: string) => {
	const kept: string[] = [];
	const bare = text.replace(/\]\([^)]*\)|<https?:[^>]*>/g, (m) => {
		kept.push(m);
		return `\uE000${kept.length - 1}\uE000`;
	});
	return setQuotes(bare).replace(/\uE000(\d+)\uE000/g, (_, i: string) => kept[Number(i)] ?? "");
};
