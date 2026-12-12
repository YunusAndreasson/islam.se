import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { anchoredReview, routeFindings } from "./codex-editor.js";
import { runCodex, settings } from "./codex-runner.js";
import { ContentOrchestrator, type VerifyItem } from "./index.js";
import { saveOutput } from "./utils.js";

vi.mock("node:child_process", async (importOriginal) => ({
	...(await importOriginal<typeof import("node:child_process")>()),
	spawn: vi.fn(),
}));
const schemaPath = fileURLToPath(new URL("../prompts/codex-editor.schema.json", import.meta.url));
const request = {
	stage: "editor" as const,
	config: {},
	repoRoot: ".",
	prompt: "Test",
	schemaPath,
	validate: anchoredReview("Test"),
};
function reply(stdout = '{"findings":[]}', stderr = "model: gpt-6.3-astra", code = 0) {
	const child = Object.assign(new EventEmitter(), {
		stdout: new PassThrough(),
		stderr: new PassThrough(),
		stdin: new PassThrough(),
		kill: vi.fn(),
	});
	vi.mocked(spawn).mockReturnValueOnce(child as unknown as ReturnType<typeof spawn>);
	return () => {
		child.stderr.write(stderr);
		child.stdout.write(stdout);
		child.emit("close", code);
	};
}
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.clearAllMocks();
});

it("pins the authenticated CLI model and only reuses matching validated reviews", async () => {
	const outputDir = mkdtempSync(join(tmpdir(), "codex-test-"));
	try {
		const input = { ...request, outputDir, resume: true };
		for (const prompt of ["Test", "Changed"]) {
			const close = reply();
			const pending = runCodex({ ...input, prompt });
			close();
			expect((await pending).run).toMatchObject({ status: "success", reported: "gpt-6.3-astra" });
			expect((await runCodex({ ...input, prompt })).run.status).toBe("cached");
		}
		expect(spawn).toHaveBeenCalledTimes(2);
		expect(spawn).toHaveBeenCalledWith(
			"codex",
			expect.arrayContaining([
				"--model",
				"gpt-6.3-astra",
				"read-only",
				'model_reasoning_effort="high"',
			]),
			expect.anything(),
		);
	} finally {
		rmSync(outputDir, { recursive: true, force: true });
	}
});

it("keeps the language override scoped to that pass", async () => {
	vi.stubEnv("CODEX_TIC_MODEL", "legacy");
	expect(settings("language", {})).toMatchObject({ requested: "legacy", effort: "medium" });
	expect(settings("editor", { model: "other", effort: "max" })).toMatchObject({
		requested: "other",
		effort: "max",
	});
	expect((await runCodex({ ...request, config: { enabled: false } })).run.status).toBe("disabled");
	expect(spawn).not.toHaveBeenCalled();
});

// The beginning of stderr was a warning, hiding expired credentials.
it.each([
	["", "warning: project config disabled\n401 Unauthorized", 1, "authentication"],
	["", "model is not available", 1, "unavailable"],
	["{}", "model: other", 0, "Unexpected"],
	["bad", "", 0, "Malformed"],
	["{}", "", 0, "Invalid"],
] as const)("diagnoses %s %s", async (stdout, stderr, code, reason) => {
	const close = reply(stdout, stderr, code);
	const pending = runCodex(request);
	close();
	expect((await pending).error).toContain(reason);
});

it("rejects output even when a timed-out child exits zero", async () => {
	vi.useFakeTimers();
	const close = reply();
	const pending = runCodex({ ...request, timeout: 10 });
	vi.advanceTimersByTime(10);
	close();
	expect((await pending).error).toContain("timed out");
});

it("routes anchored facts once, including after a reviewer rephrases the passage", () => {
	const fact = {
		kind: "fact" as const,
		claim: "Ett år.",
		passage: "Tid",
		concern: "Källa?",
		suggestion: "Kontrollera",
	};
	expect(anchoredReview("Tid")({ findings: [fact] })).toBe(true);
	expect(anchoredReview("Tid Tid")({ findings: [fact] })).toBe(false);
	expect(anchoredReview("Annan")({ findings: [fact] })).toBe(false);
	const items: VerifyItem[] = [
		{ origin: "review", claim: "ett år", sentence: "Tid", reason: "Källa?" },
	];
	const routed = routeFindings([fact, { ...fact, claim: "Två år" }], "Tiden", items);
	expect(items.map((i) => i.origin)).toEqual(["review", "codex"]);
	expect(routed.map((f) => f.verifyId)).toEqual([1, 2]);
});

// A missing Codex login used to leave no durable record of skipped review.
it.each([true, false])(
	"records failure and respects required=%s before publication",
	async (required) => {
		const outputDir = mkdtempSync(join(tmpdir(), "codex-pipeline-"));
		try {
			const dir = join(outputDir, "test");
			mkdirSync(dir);
			saveOutput(dir, "research.json", {
				topic: "Test",
				summary: "Test",
				quranReferences: [],
				quotes: [],
				bookPassages: [],
				sources: [],
			});
			saveOutput(dir, "fact-check.json", {
				overallCredibility: 9,
				verdict: "pass",
				summary: "Test",
				verifiedClaims: [],
				sourceAssessment: { totalSources: 0, highCredibility: 0 },
			});
			saveOutput(dir, "draft-meta.json", { title: "Test", body: "Ett utkast." });
			// Skip optional editing by simulating offline CLIs. If permitted, Claude then
			// attempts review and fails too, so no successful final read can be inferred.
			vi.mocked(spawn).mockImplementation(() => {
				const child = Object.assign(new EventEmitter(), {
					stdout: new PassThrough(),
					stderr: new PassThrough(),
					stdin: new PassThrough(),
				});
				queueMicrotask(() => {
					child.stderr.write("401 Unauthorized");
					child.emit("close", 1);
				});
				return child as unknown as ReturnType<typeof spawn>;
			});
			const pipeline = new ContentOrchestrator({
				outputDir,
				quiet: true,
				publish: false,
				codex: { required },
			});
			const result = await pipeline.produce("Test", undefined, undefined, { resume: true });
			expect(result.success).toBe(false);
			expect(result.codexRuns?.[0]?.status).toBe("failed");
			expect(result.codexRuns?.[0]?.fallback).toBe(required ? undefined : "Claude review only");
			expect(vi.mocked(spawn).mock.calls.at(-1)?.[0]).toBe(required ? "codex" : "claude");
			expect(existsSync(join(dir, "editorial-report.json"))).toBe(true);
			expect(existsSync(join(dir, "final.md"))).toBe(false);
		} finally {
			vi.mocked(spawn).mockReset();
			rmSync(outputDir, { recursive: true, force: true });
		}
	},
);
