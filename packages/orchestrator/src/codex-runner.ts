import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { terminate } from "./claude-runner.js";
import { loadOutput, saveOutput } from "./utils.js";

export type CodexEffort = "low" | "medium" | "high" | "xhigh" | "max";
export interface CodexOptions {
	enabled?: boolean;
	required?: boolean;
	model?: string;
	effort?: CodexEffort;
}
export interface CodexRun {
	stage: "editor" | "language";
	requested: string;
	reported?: string;
	effort: CodexEffort;
	duration: number;
	status: "success" | "cached" | "failed" | "disabled";
	error?: string;
	fallback?: string;
}
export type CodexResult<T> = { run: CodexRun; duration: number } & (
	| { success: true; data: T; error?: undefined }
	| { success: false; error: string }
);
export function settings(stage: CodexRun["stage"], options: CodexOptions) {
	const language = stage === "language";
	return {
		stage,
		requested:
			(language && process.env.CODEX_TIC_MODEL?.trim()) || options.model?.trim() || "gpt-6.3-astra",
		effort: options.effort ?? (language ? ("medium" as const) : ("high" as const)),
	};
}

function diagnostic(stderr: string, code: number | null) {
	// The CLI echoes the whole prompt. Never put it in logs or feedback.
	const tail = stderr.split("\n").slice(-25).join("\n");
	if (/401 Unauthorized|refresh token|not logged in|authentication failed/i.test(tail))
		return "Codex authentication failed. Run codex login.";
	if (/model .*not (available|supported|found)|model_not_found|unsupported model/i.test(tail))
		return "Codex model unavailable. Check --codex-model and account access.";
	if (/429|usage limit|rate limit/i.test(tail)) return "Codex rate or usage limit reached";
	if (/invalid.*schema/i.test(tail)) return "Codex rejected the output schema";
	// The CLI's own errors stand on lines of their own; the prompt never starts one like this.
	const said = /^(?:Error|error|ERROR): (.{1,200})/m.exec(tail)?.[1];
	return `Codex exited with code ${code}. ${said ?? "Check codex login status and CLI configuration."}`;
}

export function digest(value: unknown) {
	return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export interface CodexRequest<T> {
	stage: CodexRun["stage"];
	config: CodexOptions;
	prompt: string;
	repoRoot: string;
	schemaPath: string;
	validate: (value: unknown) => value is T;
	outputDir?: string;
	resume?: boolean;
	timeout?: number;
}

export async function runCodex<T>(input: CodexRequest<T>): Promise<CodexResult<T>> {
	const { stage, config, prompt, schemaPath, repoRoot, outputDir, validate } = input;
	const base = settings(stage, config);
	const start = Date.now();
	const fail = (error: string, reported?: string): CodexResult<T> => {
		const duration = Date.now() - start;
		return {
			success: false,
			error,
			duration,
			run: {
				...base,
				reported,
				duration,
				error,
				status: config.enabled === false ? "disabled" : "failed",
			},
		};
	};
	if (config.enabled === false) return fail("Codex disabled");
	const key = digest([base, prompt, readFileSync(schemaPath, "utf8")]);
	const name = `codex-${stage}-checkpoint.json`;
	if (input.resume && outputDir) {
		let saved: { key: string; data: unknown; reported?: string } | null = null;
		try {
			saved = loadOutput<{ key: string; data: unknown; reported?: string }>(outputDir, name);
		} catch {
			/* A truncated checkpoint is a cache miss. */
		}
		if (
			saved?.key === key &&
			validate(saved.data) &&
			(!saved.reported || saved.reported === base.requested)
		) {
			return {
				success: true,
				data: saved.data,
				duration: 0,
				run: { ...base, reported: saved.reported, status: "cached", duration: 0 },
			};
		}
	}
	const args = [
		"exec",
		"--ephemeral",
		"--ignore-user-config",
		"--ignore-rules",
		// Read-only, so there is nothing for a repository to protect, and the essay desk runs
		// it in an empty folder.
		"--skip-git-repo-check",
		"--sandbox",
		"read-only",
		"--cd",
		repoRoot,
		"--model",
		base.requested,
		"-c",
		`model_reasoning_effort="${base.effort}"`,
		"--output-schema",
		schemaPath,
		"-",
	];
	const timeout = input.timeout ?? 1_200_000;
	const result = await new Promise<CodexResult<T>>((resolve) => {
		const child = spawn("codex", args, { stdio: ["pipe", "pipe", "pipe"] });
		let stdout = "",
			header = "",
			tail = "",
			timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			terminate(child);
		}, timeout);
		child.on("error", (error) => {
			clearTimeout(timer);
			resolve(fail(error.message));
		});
		child.stdout.setEncoding("utf8").on("data", (chunk) => {
			stdout += chunk;
		});
		child.stderr.setEncoding("utf8").on("data", (chunk) => {
			if (header.length < 8192) header = (header + chunk).slice(0, 8192);
			tail = (tail + chunk).slice(-4096);
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			const reported = /^model: (\S+)/m.exec(header.split("\nuser\n")[0] ?? "")?.[1];
			if (timedOut) return resolve(fail(`Codex timed out after ${timeout / 1000}s`, reported));
			if (code !== 0) return resolve(fail(diagnostic(tail, code), reported));
			if (reported && reported !== base.requested)
				return resolve(fail(`Unexpected Codex model: ${reported}`, reported));
			let data: unknown;
			try {
				data = JSON.parse(stdout);
			} catch {
				return resolve(fail("Malformed Codex JSON", reported));
			}
			if (!validate(data))
				return resolve(fail("Invalid Codex response or passage anchors", reported));
			const duration = Date.now() - start;
			resolve({
				success: true,
				data,
				duration,
				run: { ...base, reported, status: "success", duration },
			});
		});
		child.stdin.on("error", () => {
			/* An early CLI exit may close stdin. */
		});
		child.stdin.end(prompt);
	});
	if (result.success && outputDir)
		saveOutput(outputDir, name, { key, data: result.data, reported: result.run.reported });
	return result;
}
