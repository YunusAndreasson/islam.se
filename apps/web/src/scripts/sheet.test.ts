import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bindSheet, openSheet } from "./sheet";

/** The numbers of a phone: a window of 729 under a toolbar, 865 without it. */
const GAP = 10;
const LVH = 865;
const LIST = 1700;

/** A dialog that lays itself out as dialog.css has it: an empty screen, then the sheet. */
class FakeDialog extends EventTarget {
	open = false;
	clientHeight = 729;
	spacer = LVH;
	attributes = new Set<string>();
	#scroll = 0;
	body = {
		sheet: this as FakeDialog,
		get offsetTop() {
			return this.sheet.offset;
		},
	};

	get offset() {
		if (!this.open) return 0;
		return this.attributes.has("data-held") ? GAP : this.spacer;
	}
	get scrollHeight() {
		return this.offset + LIST;
	}
	get scrollTop() {
		return this.#scroll;
	}
	/** Where the reader sees the top of the sheet. */
	get top() {
		return this.offset - this.#scroll;
	}
	querySelector() {
		return this.body;
	}
	hasAttribute(name: string) {
		return this.attributes.has(name);
	}
	removeAttribute(name: string) {
		this.attributes.delete(name);
	}
	toggleAttribute(name: string, on: boolean) {
		if (on) this.attributes.add(name);
		else this.attributes.delete(name);
	}
	scrollTo({ top }: { top: number }) {
		this.#scroll = Math.max(0, Math.min(top, this.scrollHeight - this.clientHeight));
		this.dispatchEvent(new Event("scroll"));
	}
	scrollBy({ top }: { top: number }) {
		this.scrollTo({ top: this.#scroll + top });
	}
	showModal() {
		this.open = true;
	}
	touch(type: "touchstart" | "touchend") {
		const event = Object.assign(new Event(type), { touches: type === "touchstart" ? [{}] : [] });
		this.dispatchEvent(event);
	}
	/** A finger down, the scroll it gives, and the finger up again. */
	pull(top: number) {
		this.touch("touchstart");
		this.scrollBy({ top });
		this.touch("touchend");
	}
}

let resized: () => void;
let dialog: FakeDialog;
const close = vi.fn(() => {
	dialog.open = false;
	dialog.dispatchEvent(new Event("close"));
});

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("window", globalThis);
	vi.stubGlobal("getComputedStyle", () => ({ scrollMarginBlockStart: `${GAP}px` }));
	vi.stubGlobal("matchMedia", () => ({ matches: true }));
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(callback: () => void) {
				resized = callback;
			}
			observe = vi.fn();
			disconnect = vi.fn();
		},
	);
	close.mockClear();
	dialog = new FakeDialog();
	const element = dialog as unknown as HTMLDialogElement;
	bindSheet(element, close);
	openSheet(element, { focus: vi.fn() } as unknown as HTMLElement);
	resized();
	vi.runAllTimers();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("a sheet", () => {
	it("opens at rest", () => {
		expect(dialog.top).toBe(GAP);
		expect(close).not.toHaveBeenCalled();
	});

	it("closes when it is pulled out of sight from rest, toolbar or not", () => {
		// 126 from the top of the scroll: under a toolbar the sheet is already gone.
		dialog.pull(126 - dialog.scrollTop);
		expect(close).toHaveBeenCalledOnce();
	});

	it("moves nothing when it takes the empty screen away and gives it back", () => {
		dialog.pull(300);
		vi.runAllTimers();
		expect(dialog.hasAttribute("data-held")).toBe(true);
		expect(dialog.top).toBe(GAP - 300);
		dialog.pull(-300);
		vi.runAllTimers();
		expect(dialog.hasAttribute("data-held")).toBe(false);
		expect(dialog.top).toBe(GAP);
	});

	it("stops at its top when it is flicked from further down, and closes on the next pull", () => {
		dialog.pull(600);
		vi.runAllTimers();
		dialog.pull(-5000);
		expect(dialog.top).toBe(GAP);
		vi.runAllTimers();
		expect(close).not.toHaveBeenCalled();
		dialog.pull(-5000);
		expect(close).toHaveBeenCalledOnce();
	});

	it("comes back when the flick catches it before the list has come to a stop", () => {
		dialog.pull(600);
		dialog.pull(-5000);
		expect(close).not.toHaveBeenCalled();
		vi.runAllTimers();
		expect(dialog.top).toBe(GAP);
	});

	it("stays where it stood when the keyboard makes the window lower", () => {
		dialog.clientHeight = 473;
		dialog.spacer = 609;
		resized();
		expect(dialog.top).toBe(GAP);
		expect(close).not.toHaveBeenCalled();
	});
});
