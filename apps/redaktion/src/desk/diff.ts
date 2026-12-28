export interface Piece {
	kind: "same" | "gone" | "new";
	text: string;
}

/** What changed between two passages, word by word, for the before/after view. */
export function diffWords(before: string, after: string): Piece[] {
	const a = before.split(/(\s+)/).filter(Boolean);
	const b = after.split(/(\s+)/).filter(Boolean);
	const width = b.length + 1;
	const table = new Uint16Array((a.length + 1) * width);
	const cell = (i: number, j: number) => table[i * width + j] ?? 0;
	for (let i = a.length - 1; i >= 0; i--)
		for (let j = b.length - 1; j >= 0; j--)
			table[i * width + j] =
				a[i] === b[j] ? cell(i + 1, j + 1) + 1 : Math.max(cell(i + 1, j), cell(i, j + 1));

	const out: Piece[] = [];
	const add = (kind: Piece["kind"], text: string) => {
		const last = out.at(-1);
		if (last?.kind === kind) last.text += text;
		else out.push({ kind, text });
	};
	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && a[i] === b[j]) {
			add("same", a[i] ?? "");
			i++;
			j++;
		} else if (j >= b.length || (i < a.length && cell(i + 1, j) >= cell(i, j + 1)))
			add("gone", a[i++] ?? "");
		else add("new", b[j++] ?? "");
	}
	return joinRuns(out);
}

/**
 * Changes with only a space or a short word between them are read as one change: the whole
 * old wording first and then the new one, the way a proofreader would mark it.
 */
function joinRuns(pieces: Piece[]): Piece[] {
	const out: Piece[] = [];
	let gone = "";
	let fresh = "";
	const flush = () => {
		if (gone) out.push({ kind: "gone", text: gone });
		if (fresh) out.push({ kind: "new", text: fresh });
		gone = "";
		fresh = "";
	};
	pieces.forEach((p, i) => {
		const between = i > 0 && i < pieces.length - 1 && p.text.trim().length <= 3;
		if (p.kind === "same" && !((gone || fresh) && between)) {
			flush();
			out.push(p);
			return;
		}
		if (p.kind !== "new") gone += p.text;
		if (p.kind !== "gone") fresh += p.text;
	});
	flush();
	return out;
}
