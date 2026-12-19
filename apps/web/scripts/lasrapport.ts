/** Read-only editorial concordance. Run with node --import tsx scripts/lasrapport.ts */
import { readdirSync, readFileSync } from "node:fs";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { headlines } from "../src/lib/headlines";

const all = process.argv.includes("--alla");
const parser = unified().use(remarkParse).use(remarkGfm);
const words = (s: string) => s.toLowerCase().match(/\p{L}+/gu) ?? [];

for (const section of ["articles", "fordjupning", "svar"]) {
	const dir = new URL(`../../../data/${section}/`, import.meta.url);
	const files = readdirSync(dir)
		.filter((name) => name.endsWith(".md"))
		.sort();
	const groups = new Map<string, Map<string, Set<string>>>();
	function record(kind: string, phrase: string, file: string) {
		if (!phrase) return;
		const phrases = groups.get(kind) ?? new Map<string, Set<string>>();
		const examples = phrases.get(phrase) ?? new Set<string>();
		examples.add(file);
		phrases.set(phrase, examples);
		groups.set(kind, phrases);
	}
	for (const name of files) {
		const source = readFileSync(new URL(name, dir), "utf8");
		const end = source.indexOf("\n---\n", 4);
		if (end < 0) throw new Error(name);
		const meta = source.slice(0, end);
		const raw = /^title: (.+)$/m.exec(meta)?.[1]?.replace(/^"|"$/g, "");
		const deck = /^description: (.+)$/m.exec(meta)?.[1];
		if (!(raw && deck)) throw new Error(name);
		const title = headlines.get(raw) ?? raw;
		record("Rubrikstarter", words(title).slice(0, 2).join(" "), name);
		if (title.endsWith("?")) record("Form", "Frågerubrik", name);
		if (/\?\s/.test(title)) record("Form", "Fortsättning efter frågetecken", name);
		for (const sentence of deck.split(/[.!?]\s+/)) {
			record("Meningsstarter i ingresser", words(sentence).slice(0, 2).join(" "), name);
		}
		// Top-level prose only. Skip block quotes, notes, tables and chart data.
		const body = source.slice(end + 5);
		for (const node of parser.parse(body).children) {
			if (node.type !== "heading" && node.type !== "paragraph") continue;
			if (node.children[0]?.type === "image") continue;
			const line = body.slice(node.position?.start.offset, node.position?.end.offset);
			const tokens = words(line);
			if (tokens.length < 2) continue;
			if (node.type === "heading") {
				record("Mellanrubriker", tokens.slice(0, 2).join(" "), name);
				if (tokens.length >= 3) record("Slut på mellanrubriker", tokens.slice(-3).join(" "), name);
			} else {
				if (tokens.length >= 3) record("Styckestarter", tokens.slice(0, 3).join(" "), name);
				for (const sentence of line.split(/[.!?]\s+/)) {
					if (/\binte\b.{1,90}\butan\b/i.test(sentence)) record("Kontraster", "inte … utan", name);
					if (/, inte /i.test(sentence)) record("Kontraster", "…, inte …", name);
				}
				if (
					tokens.slice(0, 8).join(" ") === words(deck).slice(0, 8).join(" ") &&
					tokens.length >= 8
				)
					record("Ingress i brödtext", "Åtta första orden upprepas", name);
			}
		}
	}
	console.log(`\n${section} · ${files.length} texter`);
	for (const [kind, phrases] of groups) {
		const ranked = [...phrases]
			.filter(([, names]) => names.size > 1 || kind === "Ingress i brödtext" || kind === "Form")
			.sort((a, b) => b[1].size - a[1].size);
		if (!ranked.length) continue;
		console.log(kind);
		for (const [phrase, names] of all ? ranked : ranked.slice(0, 6))
			console.log(
				`  ${names.size}  ${phrase}    ${[...names].slice(0, all ? undefined : 3).join(", ")}`,
			);
	}
}
