import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageStore } from "./page-loader";

const A = "https://islam.se/a/";
const B = "https://islam.se/b/";

const html = (body: string, init: { type?: string; url?: string } = {}) => ({
	headers: new Headers({ "content-type": init.type ?? "text/html; charset=utf-8" }),
	redirected: init.url !== undefined,
	url: init.url ?? "",
	text: async () => body,
});

const network = vi.fn();
let store: PageStore;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.stubGlobal("fetch", network);
	network.mockReset().mockImplementation(async (url: string) => html(`page ${url}`));
	store = new PageStore();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("PageStore", () => {
	it("gives the navigation the request the press already made", async () => {
		// The fault this replaced: a tap in the menu asked production for one page three times.
		expect(store.ahead(A)).toBe(true);
		expect(store.ahead(`${A}#noter`), "the fragment is the same document").toBe(false);
		const page = await store.take(A, false);
		expect(page?.html).toBe(`page ${A}`);
		expect(network).toHaveBeenCalledOnce();
	});

	it("serves Back from memory, and asks again for a page opened anew", async () => {
		await store.take(A, false);
		vi.setSystemTime(Date.now() + 20 * 60_000);
		await store.take(A, true);
		expect(network, "Back must not wait for the network").toHaveBeenCalledOnce();
		await store.take(A, false);
		expect(network, "a link pressed later gets the page as it is now").toHaveBeenCalledTimes(2);
	});

	it("does not keep a page past an hour, even for Back", async () => {
		await store.take(A, false);
		vi.setSystemTime(Date.now() + 61 * 60_000);
		await store.take(A, true);
		expect(network).toHaveBeenCalledTimes(2);
	});

	it("drops the request when the press was the start of a scroll", async () => {
		let aborted = false;
		network.mockImplementationOnce(
			(_url: string, { signal }: RequestInit) =>
				new Promise((_resolve, reject) => {
					signal?.addEventListener("abort", () => {
						aborted = true;
						reject(new DOMException("", "AbortError"));
					});
				}),
		);
		store.ahead(A);
		store.drop(A);
		expect(aborted).toBe(true);
		// The next press starts over and is not handed the dropped request.
		expect((await store.take(A, false))?.html).toBe(`page ${A}`);
		expect(network).toHaveBeenCalledTimes(2);
	});

	it("answers from the kept copy when the network does not", async () => {
		await store.take(A, false);
		vi.setSystemTime(Date.now() + 2 * 60 * 60_000);
		network.mockRejectedValue(new TypeError("offline"));
		expect((await store.take(A, false))?.html).toBe(`page ${A}`);
		expect(await store.take(B, false), "nothing kept: the router's loader decides").toBeNull();
	});

	it("leaves what is not a page to the browser, and says where a moved page went", async () => {
		network.mockResolvedValueOnce(html("%PDF", { type: "application/pdf" }));
		expect(await store.take(A, false)).toBeNull();
		network.mockResolvedValueOnce(html("moved", { url: B }));
		expect((await store.take(A, false))?.url).toBe(B);
	});

	it("keeps twenty pages, the ones used last", async () => {
		for (let i = 0; i < 20; i++) await store.take(`https://islam.se/${i}/`, false);
		await store.take("https://islam.se/0/", true);
		await store.take(A, false);
		expect(store.has("https://islam.se/0/"), "used since: stays").toBe(true);
		expect(store.has("https://islam.se/1/"), "the oldest unused goes").toBe(false);
	});
});
