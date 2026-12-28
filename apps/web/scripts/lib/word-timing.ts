import type { Segment } from "../../src/lib/arabic";

/**
 * QUL's word timing for al-Nufais was aligned by machine, and it comes with faults that
 * show in the player: a word that never lights, a light that jumps back for half a second,
 * a word that lights before the one it follows. `cleanTiming` turns it into the timeline
 * the player reads: in order, without overlap, every word lit. His own repeats of a phrase,
 * which are many, are kept.
 */

/** A segment that starts this close to the one it follows was given its start by mistake. */
const FALSE_START_MS = 250;
/** A pause this long holds a missed word; between two words in a row he rarely takes 100 ms. */
const GAP_MS = 300;
/** Shorter than this a word cannot be seen to light. */
const SHORTEST_MS = 60;

/** The tail of an ayah is often labelled with a word from further up (the last word's long
 *  vowel, taken for another). It belongs to the last word. Where the last two have only
 *  changed places, they change back. */
function nameTail(segments: readonly Segment[], words: number): Segment[] {
	const out = segments.map((s): Segment => [...s]);
	const last = out.at(-1);
	const previous = out.at(-2);
	if (!(last && previous) || last[0] === words) return out;
	const earlier = out.slice(0, -1).some(([word]) => word === last[0]);
	if (previous[0] === words && last[0] === words - 1 && !earlier) previous[0] = words - 1;
	last[0] = words;
	return out;
}

/** A segment whose start lies on, or before, that of the one it follows starts where that
 *  one ends. */
function mendStarts(segments: readonly Segment[]): Segment[] {
	const out: Segment[] = [];
	for (const [word, start, end] of segments) {
		const before = out.at(-1);
		const from =
			before && start < before[1] + FALSE_START_MS && end > before[2] ? before[2] : start;
		out.push([word, from, end]);
	}
	return out;
}

/** What it costs to follow one word with another. The next word is free. A skipped word
 *  costs, and so does a step back, which a repeated phrase earns again by its length and a
 *  stray label does not. */
function stepCost(from: number, to: number): number {
	const step = to - from;
	if (step > 0) return 0.5 * (step - 1);
	return step === 0 ? 0.5 : 1.2;
}

/** The likeliest reading: the run of segments that holds the most words in order. */
function likeliestRun(segments: readonly Segment[]): Segment[] {
	const byStart = segments.toSorted((a, b) => a[1] - b[1]);
	const best: { score: number; from: number }[] = [];
	for (const [i, [word, start]] of byStart.entries()) {
		let score = 1 - 0.5 * (word - 1);
		let from = -1;
		for (let j = 0; j < i; j++) {
			const before = byStart[j];
			const run = best[j];
			if (!(before && run) || start < before[1] + SHORTEST_MS) continue;
			const cost = stepCost(before[0], word);
			if (run.score + 1 - cost > score) {
				score = run.score + 1 - cost;
				from = j;
			}
		}
		best.push({ score, from });
	}
	const words = Math.max(0, ...byStart.map(([word]) => word));
	// The run has to arrive at the last word, so what it lacks at the end counts too.
	const ends = best.map((b, i) => b.score - 0.5 * (words - (byStart[i]?.[0] ?? 0)));
	const run: Segment[] = [];
	for (let i = ends.indexOf(Math.max(...ends)); i >= 0; i = best[i]?.from ?? -1) {
		const segment = byStart[i];
		if (segment) run.unshift([...segment]);
	}
	return run;
}

/** Shares a stretch of time between words, by how much there is to say in each. */
function share(words: readonly number[], start: number, end: number, weight: Weigh): Segment[] {
	const total = words.reduce((sum, w) => sum + weight(w), 0);
	let at = start;
	return words.map((word) => {
		const from = at;
		at += ((end - start) * weight(word)) / total;
		return [word, Math.round(from), Math.round(at)];
	});
}

type Weigh = (word: number) => number;

/** A word the alignment missed is in the silence it left there, or was swallowed by a
 *  neighbour: then the one that lasts longest for what it says gives up its part. */
function fillGaps(run: readonly Segment[], words: number, weight: Weigh): Segment[] {
	const out = run.map((s): Segment => [...s]);
	const lit = new Set(out.map(([word]) => word));
	for (let word = 1; word <= words; word++) {
		if (lit.has(word)) continue;
		const missing: number[] = [];
		for (let w = word; w <= words && !lit.has(w); w++) missing.push(w);
		const [first = word] = missing;
		const last = missing.at(-1) ?? word;
		const after = out.findIndex(
			([w], i) => w === last + 1 && (i === 0 || (out[i - 1]?.[0] ?? 0) === first - 1),
		);
		const i = after >= 0 ? after : out.findLastIndex(([w]) => w === first - 1) + 1;
		const pace = (s?: Segment): number => (s ? (s[2] - s[1]) / weight(s[0]) : 0);
		const [previous, next] = [out[i - 1], out[i]];
		if (previous && next && next[1] - previous[2] > GAP_MS * missing.length) {
			out.splice(i, 0, ...share(missing, previous[2], next[1], weight));
		} else if (previous && pace(previous) >= pace(next)) {
			out.splice(i - 1, 1, ...share([previous[0], ...missing], previous[1], previous[2], weight));
		} else if (next) {
			out.splice(i, 1, ...share([...missing, next[0]], next[1], next[2], weight));
		}
		for (const w of missing) lit.add(w);
	}
	return out;
}

/**
 * @param raw One ayah's segments, as QUL exports them.
 * @param letters How many letters each word has, in order: what a missed word's time is
 *   measured by.
 * @returns The timeline, or nothing where the export does not say where the ayah starts or
 *   ends. Such a verse plays without the light.
 */
export function cleanTiming(raw: readonly Segment[], letters: readonly number[]): Segment[] {
	const words = letters.length;
	const [opening] = raw;
	const closing = raw.at(-1);
	if (!(opening && closing) || opening[0] !== 1 || closing[2] <= closing[1]) return [];
	const weight: Weigh = (word) => Math.max(1, letters[word - 1] ?? 1);
	// A segment that ends where or before it starts says nothing: its word is a missed one.
	const timed = nameTail(raw, words).filter(([, start, end]) => end > start);
	const run = likeliestRun(mendStarts(timed));
	// The last word sounds until the ayah does.
	const last = run.at(-1);
	if (last) last[2] = Math.max(last[2], ...raw.map(([, , end]) => end));
	for (const [i, segment] of run.entries()) {
		const next = run[i + 1];
		if (next) segment[2] = Math.min(segment[2], next[1]);
	}
	// The same word twice in a row is one word held.
	const merged: Segment[] = [];
	for (const segment of run) {
		const before = merged.at(-1);
		if (before && before[0] === segment[0]) before[2] = segment[2];
		else merged.push(segment);
	}
	return fillGaps(merged, words, weight);
}

/** The clip, as loudness over time: one value for each 10 ms. */
export const FRAME_MS = 10;
/** A silence this long is his breath. A shorter one is as often a held consonant. */
const BREATH_MS = 300;
/** A sound this close to the end is the room, or the next ayah's first breath. */
const CLOSING_MS = 800;

/** Where the voice starts after a silence, and how long the silence was. */
export interface VoiceStart {
	at: number;
	silence: number;
}

/** Where he begins, and where he goes on after each breath. */
export function voiceStarts(loudness: ArrayLike<number>): VoiceStart[] {
	const sorted = Array.from(loudness).sort((a, b) => a - b);
	const floor = sorted[Math.floor(sorted.length * 0.01)] ?? 0;
	const voice = sorted[sorted.length >> 1] ?? 0;
	const threshold = floor + (voice - floor) * 0.45;
	const end = loudness.length * FRAME_MS - CLOSING_MS;
	const starts: VoiceStart[] = [];
	let silence = 0;
	for (let i = 0; i < loudness.length; i++) {
		if ((loudness[i] ?? 0) < threshold) {
			silence += FRAME_MS;
			continue;
		}
		const at = i * FRAME_MS;
		if (starts.length === 0 || (silence >= BREATH_MS && at < end)) starts.push({ at, silence });
		silence = 0;
	}
	return starts;
}

/** How far a word's start may lie from the voice's and still be the same moment. */
const SAME_MOMENT_MS = 300;
/** How far the export's first word may lie from where he begins. */
const SLACK_MS = 600;

/**
 * Sets the export's timeline on the clip's own clock. The two were cut from the same
 * recording, but through most of sura 2 the export runs four seconds late, and elsewhere up
 * to a second and a half. What they share is his voice: the first word starts where he
 * does, and after a breath a word starts.
 *
 * @returns Nothing where the export does not fit the clip, so that no word lights wrongly.
 */
export function setOnClip(
	timeline: readonly Segment[],
	starts: readonly VoiceStart[],
	duration: number,
): Segment[] {
	const [first] = timeline;
	const [opening, ...breaths] = starts;
	if (!(first && opening)) return [];
	const off = (shift: number, at: number): number =>
		Math.min(...timeline.map(([, start]) => Math.abs(start - shift - at)));
	const begun = first[1] - opening.at;
	let best = { shift: begun, score: Number.NEGATIVE_INFINITY };
	for (let slack = -SLACK_MS; slack <= SLACK_MS; slack += FRAME_MS) {
		const shift = begun + slack;
		if (first[2] - shift < opening.at + SHORTEST_MS) continue;
		const score = breaths.reduce(
			(sum, { at }) => sum + Math.max(0, 1 - off(shift, at) / SAME_MOMENT_MS),
			-Math.abs(slack) / (2 * SLACK_MS),
		);
		if (score > best.score) best = { shift, score };
	}
	const met = breaths.filter(({ at }) => off(best.shift, at) <= SAME_MOMENT_MS).length;
	const inside = (t: number): number => Math.min(duration, Math.max(0, t - best.shift));
	const set = timeline.map(([word, start, end]): Segment => [word, inside(start), inside(end)]);
	const [head] = set;
	const last = set.at(-1);
	if (!(head && last) || last[1] >= duration - SHORTEST_MS || met < breaths.length / 2) return [];
	head[1] = Math.min(head[1], opening.at);
	last[2] = duration;
	return set;
}
