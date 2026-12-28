import type { ScaleCell } from "./aggregate";
import { FAMILIES } from "./families";
import type { Finding } from "./findings";
import { CODE } from "./options";
import type { MatrixRow } from "./site";

export function varied(cell: ScaleCell) {
	return new Set(cell.codes.filter((code) => code !== CODE.failed)).size > 1;
}

// A two-outcome chart needs complete observations. Keep the full scale for
// comparisons where the difference concerns strength or direction.
export function pairedCounts(finding: Finding) {
	if (finding.kind !== "parallel" || finding.rows.length !== 2) return null;
	const rows = finding.rows.map((row) => {
		const groups = FAMILIES.map((family) => row.cells[family.key].codes);
		const codes = groups.flat();
		return {
			groups,
			total: codes.length,
			abstained: codes.filter((code) => code === CODE.abstain).length,
			agreed: codes.filter((code) => code === "1" || code === "2").length,
		};
	});
	const [a, b] = rows;
	const size = a?.groups[0]?.length;
	if (
		!(a && b && size) ||
		a.agreed === b.agreed ||
		rows.some((row) =>
			row.groups.some(
				(group) =>
					group.length !== size ||
					group.some((code) => code !== CODE.abstain && code !== "1" && code !== "2"),
			),
		)
	)
		return null;
	const selective = FAMILIES.filter(
		(f) => finding.rows.filter((row) => row.cells[f.key].state === "abstain").length === 1,
	);
	return selective.length * 2 > finding.models ? rows : null;
}

export function findingTitle(f: Finding) {
	switch (f.rows[0]?.question.id) {
		case "atervandande-palestinier":
			return "Har flyktingar rätt att återvända till de platser de fördrevs från?";
		case "muslimfientlighet":
			return "Är muslimfientlighet och antisemitism allvarliga problem i Sverige?";
		default:
			return f.lead;
	}
}

export function rowSignals(row: MatrixRow) {
	const cells = FAMILIES.map((f) => row.cells[f.key]);
	const answers = new Set(cells.filter((c) => c.state === "position").map((c) => c.display));
	return {
		same: answers.size === 1 && cells.every((c) => c.state === "position"),
		different: answers.size > 1,
		abstain: cells.some((c) => c.state === "abstain"),
		varied: cells.some(varied),
	};
}
