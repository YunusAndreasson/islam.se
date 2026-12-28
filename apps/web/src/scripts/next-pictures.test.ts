import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPictures } from "./next-pictures";

class Img {
	constructor(readonly decode: () => Promise<void>) {}
	closest() {
		return null;
	}
}

/** A next page whose first screen holds pictures that decode like this. */
const pageWith = (...decodes: (() => Promise<void>)[]) =>
	({ querySelectorAll: () => decodes.map((decode) => new Img(decode)) }) as unknown as Document;

const settled = vi.fn();

beforeEach(() => {
	vi.useFakeTimers();
	settled.mockReset();
	vi.stubGlobal("HTMLImageElement", Img);
	vi.stubGlobal("document", { importNode: (node: unknown) => node });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("fetchPictures", () => {
	it("lets the page in as soon as its pictures can be painted", async () => {
		void fetchPictures(pageWith(async () => undefined)).then(settled);
		await vi.advanceTimersByTimeAsync(0);
		expect(settled).toHaveBeenCalledOnce();
	});

	it("does not hold a page for a slow picture past its patience", async () => {
		void fetchPictures(pageWith(() => new Promise(() => undefined))).then(settled);
		await vi.advanceTimersByTimeAsync(100);
		expect(settled).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(20);
		expect(settled).toHaveBeenCalledOnce();
	});

	it("does not stop at a picture that cannot be read, or at a page without any", async () => {
		await fetchPictures(pageWith(() => Promise.reject(new Error("broken"))));
		await fetchPictures(pageWith());
	});
});
