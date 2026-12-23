/**
 * Picking the six ideas the owner sees out of some forty.
 *
 * Every pair is read blind twice, once in each order and by a different model. When both
 * name the same idea it wins; when they don't, the pair is split. Three rounds of random
 * pairs among the survivors cost far fewer calls than a full table and still separate the
 * strong from the weak; a split is worth showing in itself.
 */

export interface Contender {
	id: number;
	type: string;
	wins: number;
	losses: number;
	splits: number;
}

export type Rng = () => number;

export function shuffle<T>(items: T[], rng: Rng = Math.random): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[out[i], out[j]] = [out[j] as T, out[i] as T];
	}
	return out;
}

/** Random pairs for one round; with an odd number one idea sits it out. */
export function pairs<T>(items: T[], rng: Rng = Math.random): Array<[T, T]> {
	const mixed = shuffle(items, rng);
	const out: Array<[T, T]> = [];
	for (let i = 0; i + 1 < mixed.length; i += 2) out.push([mixed[i] as T, mixed[i + 1] as T]);
	return out;
}

/** A win counts one, a split half, over the pairs it was in. */
export const strength = (c: Contender) =>
	(c.wins + c.splits / 2 + 0.5) / (c.wins + c.losses + c.splits + 1);

export function ranked<T extends Contender>(items: T[]): T[] {
	return [...items].sort((a, b) => strength(b) - strength(a) || b.wins - a.wins || a.id - b.id);
}

export interface Slots {
	top: number[];
	wild: number | null;
	split: number | null;
}

/**
 * Four from the top (at most two of one type), the idea the models disagreed on most, and
 * one wild card from outside the ranking, of a type the board lacks when there is one.
 */
export function pickBoard(items: Contender[], rng: Rng = Math.random): Slots {
	const order = ranked(items);
	const top: Contender[] = [];
	for (const c of order) {
		if (top.length === 4) break;
		if (top.filter((t) => t.type === c.type).length < 2) top.push(c);
	}
	for (const c of order) if (top.length < 4 && !top.includes(c)) top.push(c);
	const left = order.filter((c) => !top.includes(c));
	const split = left.filter((c) => c.splits > 0).sort((a, b) => b.splits - a.splits)[0] ?? null;
	const rest = left.filter((c) => c !== split);
	const newType = rest.filter((c) => !top.some((t) => t.type === c.type));
	const wild = shuffle(newType.length ? newType : rest, rng)[0] ?? null;
	return { top: top.map((c) => c.id), wild: wild?.id ?? null, split: split?.id ?? null };
}
