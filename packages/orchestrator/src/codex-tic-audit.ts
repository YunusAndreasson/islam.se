import { readFileSync } from "node:fs";
import { type CodexOptions, runCodex } from "./codex-runner.js";
export type CodexTicPatch = {
	original: string;
	replacement: string;
	category: "anglicism" | "ai-pattern" | "colloquial" | "repetition" | "rhythm" | "word-choice";
	reason: string;
	confidence: "high" | "medium" | "low";
	semanticRisk: boolean;
};

export type CodexTicAudit = {
	verdict: "clean" | "patches";
	summary: string;
	patches: CodexTicPatch[];
};

export type AppliedCodexAudit = {
	body: string;
	applied: CodexTicPatch[];
	rejected: Array<{ patch: CodexTicPatch; reason: string }>;
};

function isCodexTicAudit(value: unknown): value is CodexTicAudit {
	if (!(value && typeof value === "object")) return false;
	const audit = value as Partial<CodexTicAudit>;
	if (!(audit.verdict === "clean" || audit.verdict === "patches")) return false;
	if (
		typeof audit.summary !== "string" ||
		!Array.isArray(audit.patches) ||
		audit.patches.length > 12
	)
		return false;
	const categories = new Set([
		"anglicism",
		"ai-pattern",
		"colloquial",
		"repetition",
		"rhythm",
		"word-choice",
	]);
	if ((audit.verdict === "clean") !== (audit.patches.length === 0)) return false;
	return audit.patches.every((patch) => {
		if (!(patch && typeof patch === "object")) return false;
		const p = patch as Partial<CodexTicPatch>;
		return (
			typeof p.original === "string" &&
			p.original.trim().length > 0 &&
			typeof p.replacement === "string" &&
			typeof p.category === "string" &&
			categories.has(p.category) &&
			typeof p.reason === "string" &&
			(p.confidence === "high" || p.confidence === "medium" || p.confidence === "low") &&
			typeof p.semanticRisk === "boolean"
		);
	});
}

export function languageAudit(options: {
	article: string;
	evalReport: string;
	adapterPromptPath: string;
	definitionPaths: string[];
	schemaPath: string;
	repoRoot: string;
	config: CodexOptions;
	resume?: boolean;
	outputDir?: string;
	examples: string;
}) {
	const definitions = options.definitionPaths
		.map(
			(path) =>
				`<existing_house_definition source="${path}">\n${readFileSync(path, "utf-8")}\n</existing_house_definition>`,
		)
		.join("\n\n");
	const prompt = `${readFileSync(options.adapterPromptPath, "utf-8")}\n\n${definitions}\n\n${options.examples}\n\n<deterministic_report>\n${options.evalReport}\n</deterministic_report>\n\n<article>\n${options.article}\n</article>`;
	return runCodex({ ...options, stage: "language", prompt, validate: isCodexTicAudit });
}

function exactOccurrences(text: string, needle: string): number {
	if (!needle) return 0;
	let count = 0;
	let from = 0;
	while (true) {
		const at = text.indexOf(needle, from);
		if (at === -1) return count;
		count++;
		from = at + needle.length;
	}
}

function protectedContent(body: string): Record<string, string[]> {
	const collect = (pattern: RegExp): string[] =>
		[...body.matchAll(pattern)].map((match) => match[0]);
	return {
		// Protect the speaker, subject and addressee even outside quotation marks.
		attributions: body
			.split(/[.!?\n]/)
			.filter((sentence) =>
				/(?:^|\s)(?:sade|säger|sa|skrev|skriver|berättade|återgav|frågade|svarade)\b/iu.test(
					sentence,
				),
			),
		links: collect(/!?\[[^\]\n]*\](?:\([^\n]*?\)|\[[^\]\n]*\])/gm),
		urls: collect(/https?:\/\/[^\s<>]+/g),
		citations: collect(/\[@[^\]\n]+\]|^\[[^\]]+\]:.*$/gm),
		figures: collect(/<figure\b[\s\S]*?<\/figure>|<img\b[^>]*>|~~~[\s\S]*?~~~/gi),
		codeFences: collect(/```[\s\S]*?```/g),
		headings: collect(/^#{1,6}\s.+$/gm),
		blockquotes: collect(/^>.*$/gm),
		footnoteDefinitions: collect(/^\[\^[^\]\n]+\]:.*(?:\n[ \t]+.*)*/gm),
		footnoteMarkers: collect(/\[\^[^\]]+\]/g),
		inlineQuotes: collect(/"[^"\n]+"|“[^”\n]+”|»[^«\n]+«|”[^”\n]+”|«[^»\n]+»/g),
		numbers: collect(/\b\d+(?:[\s.,:%–—-]+\d+)*\b/g),
	};
}

function protectedContentChanged(before: string, after: string): boolean {
	return JSON.stringify(protectedContent(before)) !== JSON.stringify(protectedContent(after));
}

/** Apply only unambiguous, high-confidence patches, then enforce immutable article material. */
export function applyCodexTicAudit(body: string, audit: CodexTicAudit): AppliedCodexAudit {
	let candidate = body;
	const applied: CodexTicPatch[] = [];
	const rejected: AppliedCodexAudit["rejected"] = [];

	for (const patch of audit.patches) {
		let reason: string | undefined;
		if (patch.confidence !== "high") reason = "confidence was not high";
		else if (patch.semanticRisk) reason = "patch carried semantic risk";
		else if (patch.original === patch.replacement) reason = "replacement was unchanged";
		else if (exactOccurrences(candidate, patch.original) !== 1)
			reason = "original was not unique in the current text";

		if (reason) {
			rejected.push({ patch, reason });
			continue;
		}
		const next = candidate.replace(patch.original, () => patch.replacement);
		if (protectedContentChanged(candidate, next)) {
			rejected.push({ patch, reason: "patch changed protected content" });
			continue;
		}
		candidate = next;
		applied.push(patch);
	}
	return { body: candidate, applied, rejected };
}
