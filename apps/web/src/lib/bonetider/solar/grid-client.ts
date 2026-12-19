// The wall's prayer-time lattice, built off the main thread.
//
// The screen's lattice is 137 × 104 cells, each a complete adhan solve: 309 ms on a desktop
// (measured, node), several times that on the kind of box behind a mosque television, at
// every boot and again at every Stockholm midnight. buildGridAsync keeps that from being one
// long task by yielding after each row, but the work still ran on the thread that beats the
// clock's colon, runs the camera move and animates the hand-off. In a worker, all the main
// thread does is receive the result.
//
// Written for a page that runs for months without a reload, so nothing here can end in a
// state only a reload would clear. A worker that errors or stops answering is terminated and
// forgotten, that one lattice is built on the main thread (buildGridAsync), and the next
// day's build starts a fresh worker. There is deliberately no »the worker is broken« flag: a
// chunk that failed to load over a mosque's wifi in March is no reason to give up in June.
import type { PrayerSettings } from "../settings";
import { buildGridAsync, type GridOptions, type SolarGrid } from "./field";
import type { GridReply, GridRequest } from "./grid-worker";

/** Long enough for a slow box to build the lattice; short enough that a worker which never
 *  answers costs the lines one wait, not the day. */
const ANSWER_WITHIN_MS = 30_000;

/** Kept between builds rather than started for each: a deploy takes the old build's worker
 *  file off the origin, and a wall that has not reloaded since could not start a new worker
 *  — while the one it already has goes on working. */
let worker: Worker | null = null;
let nextId = 0;

/** A failed worker invalidates all its pending requests. Each request listens for
 *  its own reply, and releases its listeners even if postMessage throws. */
async function requestGrid(request: GridRequest): Promise<SolarGrid> {
	worker ??= new Worker(new URL("./grid-worker.ts", import.meta.url), {
		type: "module",
		name: "bonetider-grid",
	});
	const w = worker;
	const { promise, resolve, reject } = Promise.withResolvers<SolarGrid>();
	const listeners = new AbortController();
	const { signal } = listeners;
	const fail = () => {
		if (worker === w) {
			worker = null;
			w.terminate();
		}
		reject(new Error("bonetider: grid worker failed"));
	};
	const timer = setTimeout(fail, ANSWER_WITHIN_MS);
	try {
		w.addEventListener(
			"message",
			({ data }: MessageEvent<GridReply>) => {
				if (data.id !== request.id) return;
				if ("grid" in data) resolve(data.grid);
				else reject(new Error(data.error));
			},
			{ signal },
		);
		w.addEventListener("error", fail, { signal });
		w.addEventListener("messageerror", fail, { signal });
		w.postMessage(request);
		return await promise;
	} finally {
		clearTimeout(timer);
		listeners.abort();
	}
}

/** Fall back for this build only. A later build can start a fresh worker. */
export async function buildGridOffMainThread(
	date: Date,
	settings: PrayerSettings,
	opts: GridOptions,
): Promise<SolarGrid> {
	try {
		return await requestGrid({ id: ++nextId, at: date.getTime(), settings, opts });
	} catch {
		return buildGridAsync(date, settings, opts);
	}
}
