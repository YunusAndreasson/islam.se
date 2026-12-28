import { z } from "zod";
import type { CodexRun } from "./codex-runner.js";
import type { AppliedCodexAudit } from "./codex-tic-audit.js";
import type { VerifyItem } from "./index.js";

const text = z.string().regex(/\S/);
const review = z.strictObject({
	findings: z
		.array(
			z.strictObject({
				kind: z.enum(["fact", "editorial"]),
				passage: text,
				concern: text,
				suggestion: text,
				claim: z.string(),
			}),
		)
		.max(8),
});
export type EditorialReview = z.infer<typeof review>;

export function anchoredReview(body: string) {
	return (value: unknown): value is EditorialReview => {
		const parsed = review.safeParse(value);
		return (
			parsed.success &&
			parsed.data.findings.every((f) => {
				const at = body.indexOf(f.passage);
				return (
					at >= 0 &&
					body.indexOf(f.passage, at + 1) < 0 &&
					(f.kind === "fact") === Boolean(f.claim.trim())
				);
			})
		);
	};
}
export function routeFindings(
	findings: EditorialReview["findings"],
	body: string,
	items: VerifyItem[],
) {
	const normalize = (s: string) =>
		s
			.toLowerCase()
			.replace(/\s+/gu, " ")
			.trim()
			.replace(/[.!?]+$/u, "");
	return findings.map((f) => {
		if (f.kind === "editorial")
			return {
				...f,
				verifyId: undefined,
				disposition: body.includes(f.passage) ? "passage unchanged" : "passage changed",
			};
		let index = items.findIndex((i) => normalize(i.claim) === normalize(f.claim));
		if (index < 0)
			index =
				items.push({ origin: "codex", sentence: f.passage, reason: f.concern, claim: f.claim }) - 1;
		return { ...f, disposition: "sent to Verify", verifyId: index + 1 };
	});
}

export interface EditorialReport {
	runs: CodexRun[];
	findings: ReturnType<typeof routeFindings>;
	language?: { accepted: number; rejected: number };
	changes?: Pick<AppliedCodexAudit, "applied" | "rejected">;
}
export function codexFeedback(report: EditorialReport) {
	return {
		runs: report.runs,
		findings: report.findings.length,
		verification: new Set(report.findings.flatMap((f) => (f.verifyId ? [f.verifyId] : []))).size,
		language: report.language,
	};
}
