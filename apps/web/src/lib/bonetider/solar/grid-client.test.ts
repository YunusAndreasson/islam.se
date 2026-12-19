import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../settings";
import { buildGrid, type GridOptions, type SolarGrid } from "./field";
import type { GridRequest } from "./grid-worker";

const date = new Date("2026-04-15T12:00Z");
const opts: GridOptions = { bounds: [18, 59, 18, 59] };
const fallback = buildGrid(date, DEFAULT_SETTINGS, opts);
const reply: SolarGrid = { lats: [], lons: [], pt: [] };

class TestWorker extends EventTarget {
	static current: TestWorker;
	constructor() {
		super();
		TestWorker.current = this;
	}
	postMessage = vi.fn<(request: GridRequest) => void>();
	terminate = vi.fn();

	answer(index: number, grid: SolarGrid) {
		const request = this.postMessage.mock.calls[index]?.[0];
		this.dispatchEvent(new MessageEvent("message", { data: { id: request?.id, grid } }));
	}
}

describe("prayer grid worker", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.stubGlobal("Worker", TestWorker);
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("routes out-of-order replies and clears completed deadlines", async () => {
		const { buildGridOffMainThread: build } = await import("./grid-client");
		const first = build(date, DEFAULT_SETTINGS, opts);
		const second = build(date, DEFAULT_SETTINGS, opts);
		const worker = TestWorker.current;
		worker.answer(1, reply);
		worker.answer(0, fallback);
		expect(await second).toBe(reply);
		expect(await first).toBe(fallback);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("falls back for every pending request on a worker error", async () => {
		const { buildGridOffMainThread: build } = await import("./grid-client");
		const first = build(date, DEFAULT_SETTINGS, opts);
		const second = build(date, DEFAULT_SETTINGS, opts);
		const worker = TestWorker.current;
		worker.dispatchEvent(new Event("error"));
		expect(await Promise.all([first, second])).toEqual([fallback, fallback]);
		expect(worker.terminate).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("recovers after a timeout and retries the worker on the next build", async () => {
		const { buildGridOffMainThread: build } = await import("./grid-client");
		const pending = build(date, DEFAULT_SETTINGS, opts);
		const stalled = TestWorker.current;
		await vi.advanceTimersByTimeAsync(30_000);
		expect(await pending).toEqual(fallback);
		expect(stalled.terminate).toHaveBeenCalledOnce();
		const retry = build(date, DEFAULT_SETTINGS, opts);
		expect(TestWorker.current).not.toBe(stalled);
		TestWorker.current.answer(0, reply);
		expect(await retry).toBe(reply);
	});

	it("keeps a working worker after a synchronous message failure", async () => {
		const { buildGridOffMainThread: build } = await import("./grid-client");
		const pending = build(date, DEFAULT_SETTINGS, opts);
		const worker = TestWorker.current;
		worker.postMessage.mockImplementationOnce(() => {
			throw new Error("Cannot clone");
		});
		expect(await build(date, DEFAULT_SETTINGS, opts)).toEqual(fallback);
		worker.answer(0, reply);
		expect(await pending).toBe(reply);
		expect(worker.terminate).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});
});
