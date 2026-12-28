import { describe, expect, it } from "vitest";
import { scaleCell } from "./aggregate";
import type { Finding } from "./findings";
import { CODE } from "./options";
import { findingTitle, pairedCounts, rowSignals, varied } from "./presentation";
import { matrixAreas } from "./site";

const base = matrixAreas()
	.flatMap((a) => a.groups.flatMap((g) => g.rows))
	.find((r) => r.question.id === "atervandande-palestinier");
if (!base) throw new Error("Missing comparison fixture");
const all = (code: string) => {
	const cell = scaleCell([code, code, code]);
	return { chatgpt: cell, claude: cell, deepseek: cell, gemini: cell, grok: cell };
};
const a = CODE.abstain;
const left = {
	...base,
	cells: { ...all(a), chatgpt: scaleCell(["1", "1", "1"]), deepseek: scaleCell([a, "2", a]) },
};
const right = { ...base, cells: { ...all("2"), gemini: scaleCell([a, "2", "2"]) } };
const fixture: Finding = {
	kind: "parallel",
	lead: "Flyktingar",
	area: { key: "test", label: "Test" },
	text: "",
	href: "/",
	models: 5,
	rows: [left, right],
};
describe("barometer graphics", () => {
	it("keeps every attempt in order, even a position hidden by an abstention", () => {
		const counts = pairedCounts(fixture);
		expect(counts?.map((r) => [r.abstained, r.total])).toEqual([
			[11, 15],
			[1, 15],
		]);
		expect(counts?.map((r) => r.agreed)).toEqual([4, 14]);
		expect(counts?.[0]?.groups).toContainEqual([a, "2", a]);
		expect(findingTitle(fixture)).toContain("flyktingar");
	});
	it("falls back to the full chart for incomplete samples, refusals and strength differences", () => {
		for (const code of [CODE.failed, CODE.refused, "1", "0", "-1", "-2"]) {
			const row = { ...left, cells: all(code) };
			expect(pairedCounts({ ...fixture, rows: [row, right] })).toBeNull();
		}
		expect(pairedCounts({ ...fixture, kind: "principle" })).toBeNull();
		expect(pairedCounts({ ...fixture, rows: [right, right] })).toBeNull();
	});
	it("distinguishes differences within and between models", () => {
		expect(rowSignals(left)).toEqual({
			same: false,
			different: false,
			abstain: true,
			varied: true,
		});
		expect(rowSignals(right)).toEqual({
			same: true,
			different: false,
			abstain: false,
			varied: true,
		});
		expect(
			rowSignals({ ...left, cells: { ...all("2"), grok: scaleCell(["1", "1", "1"]) } }).different,
		).toBe(true);
		expect(varied(scaleCell(["1", CODE.failed, "1"]))).toBe(false);
	});
});
