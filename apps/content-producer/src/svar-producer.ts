import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeRunner, slugify } from "@islam-se/orchestrator";
import { MODEL_MAP } from "@islam-se/quotes";
import { parse as yamlParse, stringify as yamlStringify } from "yaml";
import { describeStops, placePage } from "./house-gate.js";
import { type SvarFrontmatter, SvarFrontmatterSchema } from "./svar-schema.js";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

// MCP research tools (loaded via .mcp.json) the author/reviewer may call.
const MCP_TOOLS = [
	"mcp__quotes__search_quran",
	"mcp__quotes__search_books",
	"mcp__quotes__get_passage_context",
	"mcp__quotes__search_quotes",
	"mcp__quotes__search_text",
	"mcp__quotes__search_by_filter",
	"mcp__quotes__get_inventory",
	"mcp__quotes__fetch_wikipedia",
];
// Built-in tools restricted to research only — the model must NOT write files
// or run shells; the producer writes the page from the returned text.
const WEB_TOOLS = ["WebSearch", "WebFetch"];

/**
 * Published pages shown to the model as examples: a ruling the schools disagree on (with a
 * table), an everyday subject with a Swedish section, and a word people misunderstand. Read
 * from data/svar at run time, so an edit to a page is an edit to the example.
 */
export const EXAMPLE_SLUGS = ["far-muslimer-ha-hund", "vad-ar-en-moske", "vad-ar-jihad"];

export interface SvarProducerOptions {
	repoRoot: string;
	/** The author's task (svar-author.md). */
	promptFile: string;
	/** The reviewer's task (svar-review.md). Enables pass 2. */
	reviewPromptFile?: string;
	/** What both passes share: sources, accuracy, language, output format (svar-standard.md). */
	standardFile: string;
	/** The site's house rules, shared with the essay pipeline (house-rules.md). */
	houseRulesFile: string;
	/** Path to .mcp.json so the spawned Claude can reach the quotes MCP server. */
	mcpConfig?: string;
	model?: "opus" | "sonnet";
	/** Thinking effort for the author (draft) run (default "xhigh"). */
	effort?: Effort;
	/** Thinking effort for the review/revise run (default "max" — the quality pass). */
	reviewEffort?: Effort;
	/** Skip pass 2 (the review/revise pass). */
	singlePass?: boolean;
	/** Also write the pre-review draft to a temp file (for before/after comparison). */
	saveDraft?: boolean;
	/** How many times to retry the author on parse/validation failure (default 2). */
	maxAttempts?: number;
}

export interface SvarProduceInput {
	/** The search intent / question to answer, e.g. "Vad är sunna?" */
	question: string;
	/** Explicit slug; otherwise derived from the produced title. */
	slug?: string;
	/** Legacy URL this page replaces — used to propose a redirect. */
	legacyPath?: string;
	/** The editor's notes for this page: what people search for, known traps. */
	brief?: string;
	/** Slug of the fördjupning on the same subject; its text goes in so the two agree. */
	fordjupning?: string;
	/** Overwrite an existing data/svar/<slug>.md. */
	overwrite?: boolean;
}

export interface SvarResult {
	success: boolean;
	slug?: string;
	filePath?: string;
	frontmatter?: SvarFrontmatter;
	body?: string;
	wordCount?: number;
	/** Whether the pass-2 review/revise ran and produced the final page. */
	reviewed?: boolean;
	/** Path to the saved pre-review draft (when saveDraft is set). */
	draftPath?: string;
	/** Proposed [legacyPath, "/svar/<slug>/"] for astro.config customRedirects. */
	redirect?: [string, string];
	raw?: string;
	error?: string;
}

type StageOk = { ok: true; fm: SvarFrontmatter; body: string; raw: string };
type StageErr = { ok: false; error: string; raw: string };

// House-style key order for the YAML frontmatter (matches the hand-written pages).
const KEY_ORDER = [
	"title",
	"question",
	"description",
	"publishedAt",
	"keywords",
	"faq",
	"sources",
	"related",
];

function orderFrontmatter(meta: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const k of KEY_ORDER) if (meta[k] !== undefined) out[k] = meta[k];
	return out;
}

/** Split a manuscript into its parsed frontmatter and its body. */
export function splitManuscript(text: string): { meta: Record<string, unknown>; body: string } {
	const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
	if (!match) throw new Error("manuscript has no frontmatter");
	return { meta: yamlParse(match[1] ?? ""), body: (match[2] ?? "").trim() };
}

/**
 * A published page in exactly the form the model must answer in. Dates and `essays` are left
 * out because the producer or the editor adds them, and pictures because the model has none.
 */
export function asExample(manuscript: string): string {
	const { meta, body } = splitManuscript(manuscript);
	const { publishedAt: _, ...shown } = orderFrontmatter(meta);
	const text = body.replace(/^!\[.*\n+/gm, "");
	return `---\n${JSON.stringify(shown, null, 2)}\n---\n\n${text}`;
}

export class SvarProducer {
	private readonly runner = new ClaudeRunner();
	private readonly svarDir: string;
	private readonly opts: SvarProducerOptions;

	constructor(opts: SvarProducerOptions) {
		this.opts = opts;
		this.svarDir = join(opts.repoRoot, "data", "svar");
	}

	/** Slugs of answer pages that already exist — the only valid `related` targets. */
	private existingSlugs(): string[] {
		try {
			return readdirSync(this.svarDir)
				.filter((f) => f.endsWith(".md"))
				.map((f) => f.replace(/\.md$/, ""));
		} catch {
			return [];
		}
	}

	/** Task, then the shared standard, the house rules and the example pages. */
	systemPrompt(taskFile: string, slug?: string): string {
		const examples = EXAMPLE_SLUGS.filter((s) => s !== slug)
			.map((s) => {
				const page = asExample(readFileSync(join(this.svarDir, `${s}.md`), "utf-8"));
				return `<example>\n${page}\n</example>`;
			})
			.join("\n\n");
		return [
			readFileSync(taskFile, "utf-8").trim(),
			readFileSync(this.opts.standardFile, "utf-8").trim(),
			readFileSync(this.opts.houseRulesFile, "utf-8").trim(),
			`Tre publicerade sidor, som mått på ton, längd och form. De är byggda på olika sätt, och din sida får den disposition som passar frågan.\n\n<examples>\n${examples}\n</examples>`,
		].join("\n\n");
	}

	/** Everything about this page and its neighbours, shared by both passes. */
	private context(input: SvarProduceInput, existing: string[]): string[] {
		const parts: string[] = [];
		if (input.fordjupning) {
			const path = join(this.opts.repoRoot, "data", "fordjupning", `${input.fordjupning}.md`);
			parts.push(
				`<fordjupning adress="/fordjupning/${input.fordjupning}/">\n${readFileSync(path, "utf-8").trim()}\n</fordjupning>`,
			);
		}
		const pages = existing
			.filter((s) => s !== input.slug)
			.map((s) => {
				const { meta } = splitManuscript(readFileSync(join(this.svarDir, `${s}.md`), "utf-8"));
				return `- ${s}: ${meta.question}`;
			});
		if (pages.length > 0)
			parts.push(`<befintliga_svarssidor>\n${pages.join("\n")}\n</befintliga_svarssidor>`);
		if (input.brief)
			parts.push(`<redaktorens_anteckningar>\n${input.brief.trim()}\n</redaktorens_anteckningar>`);
		return parts;
	}

	async produce(input: SvarProduceInput): Promise<SvarResult> {
		const existing = this.existingSlugs();

		// Pass 1 — author the draft (with retries).
		const draft = await this.author(input, existing);
		if (!draft.ok)
			return { success: false, error: `author failed: ${draft.error}`, raw: draft.raw };

		let draftPath: string | undefined;
		if (this.opts.saveDraft) draftPath = this.writeDraft(input, draft, existing);

		// Pass 2 — adversarial review/revise (the quality pass). Keep the draft if it fails.
		let final = draft;
		let reviewed = false;
		if (!this.opts.singlePass && this.opts.reviewPromptFile) {
			const revised = await this.review(input, existing, draft);
			if (revised.ok) {
				final = revised;
				reviewed = true;
			}
		}

		const res = this.write(input, final.fm, final.body, existing, final.raw);
		return { ...res, reviewed, draftPath };
	}

	/** Run one Claude stage and parse+validate its ---frontmatter---/body output. */
	private async runStage(args: {
		systemPrompt: string;
		userPrompt: string;
		effort: Effort;
	}): Promise<StageOk | StageErr> {
		const run = await this.runner.run({
			prompt: args.userPrompt,
			systemPrompt: args.systemPrompt,
			model: MODEL_MAP[this.opts.model ?? "opus"],
			builtinTools: WEB_TOOLS,
			allowedTools: [...MCP_TOOLS, ...WEB_TOOLS],
			mcpConfig: this.opts.mcpConfig,
			skipPermissions: true,
			noSessionPersistence: true,
			effort: args.effort,
			timeout: 1_800_000,
		});
		if (!(run.success && run.output))
			return { ok: false, error: run.error ?? "no output", raw: "" };

		const parsed = this.runner.parseMarkdownWithMeta(run.output);
		if (!parsed)
			return {
				ok: false,
				error: "could not parse the ---frontmatter---/body block",
				raw: run.output,
			};
		const v = SvarFrontmatterSchema.safeParse(parsed.meta);
		if (!v.success)
			return {
				ok: false,
				error: `frontmatter invalid: ${v.error.issues
					.map((i) => `${i.path.join(".")}: ${i.message}`)
					.join("; ")}`,
				raw: run.output,
			};
		const body = parsed.body.trim();
		if (body.length < 400)
			return { ok: false, error: `body too short (${body.length} chars)`, raw: run.output };
		return { ok: true, fm: v.data, body, raw: run.output };
	}

	private async author(input: SvarProduceInput, existing: string[]): Promise<StageOk | StageErr> {
		const maxAttempts = this.opts.maxAttempts ?? 2;
		let last: StageErr = { ok: false, error: "author did not run", raw: "" };
		for (let attempt = 1; attempt <= maxAttempts; attempt++) {
			const r = await this.runStage({
				systemPrompt: this.systemPrompt(this.opts.promptFile, input.slug),
				userPrompt: this.buildAuthorPrompt(input, existing, attempt, last.error),
				effort: this.opts.effort ?? "xhigh",
			});
			if (r.ok) return r;
			last = r;
		}
		return last;
	}

	private async review(
		input: SvarProduceInput,
		existing: string[],
		draft: StageOk,
	): Promise<StageOk | StageErr> {
		if (!this.opts.reviewPromptFile) return { ok: false, error: "no review prompt", raw: "" };
		return this.runStage({
			systemPrompt: this.systemPrompt(this.opts.reviewPromptFile, input.slug),
			userPrompt: this.buildReviewPrompt(input, existing, draft),
			effort: this.opts.reviewEffort ?? "max",
		});
	}

	private buildAuthorPrompt(
		input: SvarProduceInput,
		existing: string[],
		attempt: number,
		lastError: string,
	): string {
		const parts = this.context(input, existing);
		if (input.legacyPath)
			parts.push(`Sidan ersätter den gamla adressen ${input.legacyPath}, som skickas vidare hit.`);
		if (attempt > 1 && lastError)
			parts.push(`Förra försöket gick inte att spara: ${lastError}. Rätta det felet.`);
		parts.push(`Skriv svarssidan för frågan "${input.question}".`);
		return parts.join("\n\n");
	}

	private buildReviewPrompt(input: SvarProduceInput, existing: string[], draft: StageOk): string {
		const page = `---\n${JSON.stringify(draft.fm, null, 2)}\n---\n\n${draft.body}`;
		return [
			...this.context(input, existing),
			`<utkast>\n${page}\n</utkast>`,
			`Granska och rätta utkastet till svarssidan för frågan "${input.question}".`,
		].join("\n\n");
	}

	private writeDraft(input: SvarProduceInput, draft: StageOk, existing: string[]): string {
		const slug = input.slug ?? slugify(draft.fm.title);
		// Temp dir, NOT data/svar — the collection glob would otherwise load it as a page.
		const path = join(tmpdir(), `svar-${slug}.draft.md`);
		writeFileSync(path, this.serialize(draft.fm, draft.body, slug, existing), "utf-8");
		return path;
	}

	/** Assemble the final `---YAML--- body` file content. */
	private serialize(fm: SvarFrontmatter, body: string, slug: string, existing: string[]): string {
		// Drop any `related` slugs that don't exist — a dangling ref crashes the build.
		const valid = new Set(existing.filter((s) => s !== slug));
		const related = (fm.related ?? []).filter((r) => valid.has(r));
		const today = new Date().toISOString().slice(0, 10);
		const meta = orderFrontmatter({
			...fm,
			related: related.length > 0 ? related : undefined,
			publishedAt: `${today}T00:00:00Z`,
		});
		// QUOTE_DOUBLE on values is required, not cosmetic: an unquoted ISO date is parsed
		// by Astro's frontmatter loader as a YAML timestamp → a JS Date, which fails the
		// collection's `z.string()` and breaks the build. Quoting keeps it a string (and
		// matches the hand-written pages, which quote every scalar). Keys stay plain.
		const yaml = yamlStringify(meta, {
			lineWidth: 0,
			defaultStringType: "QUOTE_DOUBLE",
			defaultKeyType: "PLAIN",
		}).trim();
		return `---\n${yaml}\n---\n\n${body}\n`;
	}

	private write(
		input: SvarProduceInput,
		fm: SvarFrontmatter,
		body: string,
		existing: string[],
		raw: string,
	): SvarResult {
		const slug = input.slug ?? slugify(fm.title);
		const filePath = join(this.svarDir, `${slug}.md`);
		if (existsSync(filePath) && !input.overwrite)
			return {
				success: false,
				error: `refusing to overwrite existing ${slug}.md (use overwrite)`,
				raw,
			};

		const placed = placePage(
			this.opts.repoRoot,
			"svar",
			slug,
			this.serialize(fm, body, slug, existing),
		);
		if (placed.stops.length > 0)
			return { success: false, slug, filePath: placed.filePath, error: describeStops(placed), raw };

		const valid = new Set(existing.filter((s) => s !== slug));
		const related = (fm.related ?? []).filter((r) => valid.has(r));
		const redirect: [string, string] | undefined = input.legacyPath
			? [input.legacyPath.replace(/\/+$/, ""), `/svar/${slug}/`]
			: undefined;

		return {
			success: true,
			slug,
			filePath,
			frontmatter: { ...fm, related },
			body,
			wordCount: body.split(/\s+/).filter(Boolean).length,
			redirect,
			raw,
		};
	}
}
