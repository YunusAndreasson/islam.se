/** What a reader meets first: everything before the first heading. Null when it cannot be told. */
export function splitOpening(body: string): { opening: string; rest: string } | null {
	const at = body.search(/^## /m);
	if (at <= 0) return null;
	const opening = body.slice(0, at).trim();
	const words = opening.split(/\s+/).length;
	return words < 40 || words > 450 ? null : { opening, rest: body.slice(at) };
}

const noteRefs = (text: string) => [...text.matchAll(/\[\^([^\]]+)\]/g)].map((m) => m[1]);

/** The essay with another opening. New notes go last; the numbering is set afterwards. */
export const withOpening = (opening: string, rest: string, notes: string[]): string =>
	[opening, rest.trim(), ...notes].join("\n\n");

/** What makes another opening impossible to put in place, or "". */
export function unfit(opening: string, body: string): string {
	if (/^#|^---|<[a-z/!]/im.test(opening)) return "it holds a heading or markup";
	const known = new Set([...body.matchAll(/^\[\^([^\]]+)\]:/gm)].map((m) => m[1]));
	const lost = noteRefs(opening).filter((n) => !known.has(n));
	return lost.length ? `it points at notes that do not exist: ${lost.join(", ")}` : "";
}
