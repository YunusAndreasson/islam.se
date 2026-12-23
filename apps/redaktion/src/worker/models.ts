import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeRunner, type ClaudeRunOptions, runCodex } from "@islam-se/orchestrator";
import { getModelId, type ModelTier } from "@islam-se/quotes";
import { z } from "zod";
import { isUsageLimit } from "../desk/limits.ts";
import { mcpConfig, newPrompts } from "./paths.ts";

/** A model said the usage limit is reached. The job is parked, not failed. */
export class UsageLimit extends Error {}

export function raise(error: string | undefined, what: string): never {
	const text = error ?? "no error text";
	if (isUsageLimit(text)) throw new UsageLimit(text);
	throw new Error(`${what}: ${text}`);
}

/** Inputs as tagged blocks, in the order given. Empty ones are left out. */
export function tagged(inputs: Record<string, string | undefined>): string {
	return Object.entries(inputs)
		.filter(([, value]) => value?.trim())
		.map(([tag, value]) => `<${tag}>\n${value?.trim()}\n</${tag}>`)
		.join("\n\n");
}

/**
 * JSON Schema both CLIs accept. OpenAI's strict mode refuses length limits, so they are
 * left to zod, which checks the answer anyway.
 */
export function jsonSchema(schema: z.ZodType): object {
	const drop = new Set([
		"$schema",
		"minLength",
		"maxLength",
		"minItems",
		"maxItems",
		"minimum",
		"maximum",
		"exclusiveMinimum",
		"exclusiveMaximum",
	]);
	const clean = (node: unknown): unknown => {
		if (Array.isArray(node)) return node.map(clean);
		if (!node || typeof node !== "object") return node;
		return Object.fromEntries(
			Object.entries(node).flatMap(([key, value]) => (drop.has(key) ? [] : [[key, clean(value)]])),
		);
	};
	return clean(z.toJSONSchema(schema)) as object;
}

const runner = new ClaudeRunner();

export interface Ask<T> {
	/** File under prompts/redaktion/. */
	prompt: string;
	inputs: Record<string, string | undefined>;
	schema: z.ZodType<T>;
	/** Shown in errors: »Angles«. */
	what: string;
}

export async function askClaude<T>(
	ask: Ask<T> & {
		tools?: string[];
		tier?: ModelTier;
		effort?: ClaudeRunOptions["effort"];
		timeout?: number;
	},
): Promise<T> {
	const usesCorpus = ask.tools?.some((tool) => tool.startsWith("mcp__"));
	const result = await runner.runJSON<T>(
		{
			prompt: join(newPrompts, ask.prompt),
			userContent: tagged(ask.inputs),
			model: getModelId(ask.tier ?? "opus"),
			effort: ask.effort ?? "high",
			timeout: ask.timeout ?? 20 * 60_000,
			allowedTools: ask.tools ?? [],
			builtinTools: (ask.tools ?? []).filter((tool) => !tool.startsWith("mcp__")),
			mcpConfig: usesCorpus ? mcpConfig : undefined,
			jsonSchema: jsonSchema(ask.schema),
			noSessionPersistence: true,
			skipPermissions: true,
		},
		ask.schema,
	);
	if (!result.success || result.data === undefined) raise(result.error, ask.what);
	return result.data;
}

/** The same question to Astra. It reads what it is given and has no tools of ours. */
export async function askAstra<T>(
	ask: Ask<T> & { effort?: "low" | "medium" | "high" | "xhigh"; timeout?: number },
): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "redaktion-"));
	try {
		const schemaPath = join(dir, "schema.json");
		writeFileSync(schemaPath, JSON.stringify(jsonSchema(ask.schema)));
		const result = await runCodex<T>({
			stage: "editor",
			config: { effort: ask.effort ?? "medium" },
			prompt: `${readFileSync(join(newPrompts, ask.prompt), "utf8")}\n\n${tagged(ask.inputs)}`,
			repoRoot: dir,
			schemaPath,
			validate: (value): value is T => ask.schema.safeParse(value).success,
			timeout: ask.timeout ?? 15 * 60_000,
		});
		if (!result.success) raise(result.error, `${ask.what} (Astra)`);
		return result.data;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Run tasks a few at a time, keeping their order. The first error stops the rest. */
export async function inParallel<A, B>(
	items: A[],
	limit: number,
	run: (item: A) => Promise<B>,
): Promise<B[]> {
	const out: B[] = new Array(items.length);
	let next = 0;
	let stopped = false;
	const lane = async () => {
		while (next < items.length && !stopped) {
			const i = next++;
			try {
				out[i] = await run(items[i] as A);
			} catch (error) {
				stopped = true;
				throw error;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
	return out;
}
