import { describe, expect, it } from "vitest";
import { type Contender, pairs, pickBoard } from "./board.ts";

const c = (id: number, type: string, wins: number, losses: number, splits = 0): Contender => ({
	id,
	type,
	wins,
	losses,
	splits,
});
const fixed = () => 0.4;

describe("the idea board", () => {
	it("pairs everyone once, and leaves one out of an odd field", () => {
		const out = pairs([1, 2, 3, 4, 5], fixed);
		expect(out).toHaveLength(2);
		expect(new Set(out.flat()).size).toBe(4);
	});
	it("shows four strong ones, one the judges split on and one wild card, never one twice", () => {
		const field = [
			c(1, "arkivfynd", 3, 0),
			c(2, "arkivfynd", 3, 0),
			c(3, "arkivfynd", 3, 0),
			c(4, "natur", 2, 1),
			c(5, "framtid", 2, 1),
			c(6, "granskning", 0, 0, 3),
			c(7, "inre-liv", 0, 1),
			c(8, "arkivfynd", 0, 1),
		];
		const { top, wild, split } = pickBoard(field, fixed);
		expect(top).toEqual([1, 2, 4, 5]);
		expect(split).toBe(6);
		expect(wild).toBe(7);
	});
	it("fills the board from one type when there is nothing else", () => {
		const field = [1, 2, 3, 4, 5].map((id) => c(id, "natur", 1, 0));
		const { top, wild, split } = pickBoard(field, fixed);
		expect(top).toHaveLength(4);
		expect(wild).toBe(5);
		expect(split).toBeNull();
	});
});
