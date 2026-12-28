import { describe, expect, it } from "vitest";
import type { Segment } from "../../src/lib/arabic";
import { cleanTiming, FRAME_MS, setOnClip, voiceStarts } from "./word-timing";

const even = (words: number): number[] => Array.from({ length: words }, () => 4);
const words = (segments: readonly Segment[]): number[] => segments.map(([word]) => word);

describe("cleanTiming", () => {
	it("keeps a good timeline, repeats and all", () => {
		const good: Segment[] = [
			[1, 0, 400],
			[2, 450, 900],
			[1, 1500, 1900],
			[2, 1950, 2400],
			[3, 2450, 3000],
		];
		expect(cleanTiming(good, even(3))).toEqual(good);
	});

	it("gives a stray label at the end to the last word, and the word it named its time", () => {
		// 4:82: word 3 was swallowed by word 4, and its label set on the last word's long vowel.
		const cleaned = cleanTiming(
			[
				[1, 0, 790],
				[2, 840, 2670],
				[4, 2720, 7030],
				[5, 7080, 7590],
				[3, 7600, 8200],
			],
			even(5),
		);
		expect(words(cleaned)).toEqual([1, 2, 3, 4, 5]);
		expect(cleaned.at(-1)).toEqual([5, 7080, 8200]);
	});

	it("puts the last two words back in order where they changed places", () => {
		// 1:7
		const cleaned = cleanTiming(
			[
				[1, 0, 1000],
				[3, 1100, 2200],
				[2, 1500, 9000],
			],
			even(3),
		);
		expect(words(cleaned)).toEqual([1, 2, 3]);
	});

	it("sets a missed word in the silence it left", () => {
		const cleaned = cleanTiming(
			[
				[1, 0, 1000],
				[3, 4000, 5000],
			],
			even(3),
		);
		expect(cleaned[1]).toEqual([2, 1000, 4000]);
	});

	it("gives nothing where the opening or the close is missing", () => {
		expect(
			cleanTiming(
				[
					[2, 0, 500],
					[1, 550, 900],
				],
				even(2),
			),
		).toEqual([]);
		expect(
			cleanTiming(
				[
					[1, 0, 500],
					[2, 29_600, 6548],
				],
				even(2),
			),
		).toEqual([]);
		expect(cleanTiming([], even(2))).toEqual([]);
	});
});

/** Loudness with a voice in each [from, to] in ms, and silence around it. */
function clip(duration: number, voices: [number, number][]): number[] {
	return Array.from({ length: duration / FRAME_MS }, (_, i) =>
		voices.some(([from, to]) => i * FRAME_MS >= from && i * FRAME_MS < to) ? 3 : 0.5,
	);
}

describe("setOnClip", () => {
	const sound = clip(8000, [
		[300, 2000],
		[2100, 4000],
		[4600, 7600],
	]);

	it("hears where he starts and where he goes on after a breath, not every short stop", () => {
		expect(voiceStarts(sound)).toEqual([
			{ at: 300, silence: 300 },
			{ at: 4600, silence: 600 },
		]);
	});

	it("moves a timeline that runs four seconds late onto the voice", () => {
		const late: Segment[] = [
			[1, 4300, 6000],
			[2, 6100, 8500],
			[3, 8600, 9900],
		];
		expect(setOnClip(late, voiceStarts(sound), 8000)).toEqual([
			[1, 300, 2000],
			[2, 2100, 4500],
			[3, 4600, 8000],
		]);
	});

	it("lights nothing where no word starts after his breaths", () => {
		const wrong: Segment[] = [
			[1, 0, 1500],
			[2, 1500, 6200],
			[3, 6200, 7000],
		];
		expect(setOnClip(wrong, voiceStarts(sound), 8000)).toEqual([]);
	});
});
