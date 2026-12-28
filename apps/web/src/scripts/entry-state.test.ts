import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepInEntry } from "./entry-state";

let doc: EventTarget;
let state: Record<string, unknown> | null;
const scrolled = vi.fn();
const leave = (navigationType: "push" | "traverse") =>
	doc.dispatchEvent(Object.assign(new Event("astro:before-preparation"), { navigationType }));

beforeEach(() => {
	doc = new EventTarget();
	state = { index: 3 };
	scrolled.mockReset();
	vi.stubGlobal("document", doc);
	vi.stubGlobal("scrollY", 740);
	vi.stubGlobal("scrollTo", scrolled);
	vi.stubGlobal("history", {
		get state() {
			return state;
		},
		replaceState: (next: Record<string, unknown>) => {
			state = next;
		},
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("keepInEntry", () => {
	it("writes the setting beside the router's own state and gives it back", () => {
		const page = new AbortController();
		keepInEntry("search", () => "fasta", vi.fn(), page.signal);
		leave("push");
		page.abort();
		expect(state).toEqual({ index: 3, search: { value: "fasta", top: 740 } });

		const restore = vi.fn();
		keepInEntry("search", () => undefined, restore, new AbortController().signal);
		expect(restore).toHaveBeenCalledWith("fasta");
		expect(scrolled).toHaveBeenCalledWith({ top: 740, behavior: "instant" });
	});

	it("starts clean on a new entry", () => {
		const restore = vi.fn();
		keepInEntry("search", () => undefined, restore, new AbortController().signal);
		expect(restore).not.toHaveBeenCalled();
		expect(scrolled).not.toHaveBeenCalled();
	});

	it("does not write on the way back, when the entry is the other page's", () => {
		keepInEntry("search", () => "fasta", vi.fn(), new AbortController().signal);
		leave("traverse");
		expect(state).toEqual({ index: 3 });
	});
});
