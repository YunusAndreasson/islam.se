import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { dataDir } from "../db/client.ts";

/**
 * Tells open pages that something has changed. SQLite counts every write made by another
 * connection, so one connection that only watches sees both the worker and the web server.
 */

const listeners = new Set<() => void>();
let timer: NodeJS.Timeout | undefined;

/** The publish script answers with a file, not in the database. */
function answersAt(): number {
	const dir = resolve(process.env.REDAKTION_OUTBOX ?? join(dataDir(), "outbox"));
	if (!existsSync(dir)) return 0;
	return readdirSync(dir)
		.map((name) => join(dir, name, "result.json"))
		.reduce(
			(latest, path) => (existsSync(path) ? Math.max(latest, statSync(path).mtimeMs) : latest),
			0,
		);
}

function watch(): void {
	const conn = new Database(join(dataDir(), "redaktion.db"), { readonly: true });
	const read = () => `${conn.pragma("data_version", { simple: true })}-${answersAt()}`;
	let seen = read();
	timer = setInterval(() => {
		const now = read();
		if (now === seen) return;
		seen = now;
		for (const tell of listeners) tell();
	}, 1000);
	timer.unref();
}

export function eventStream(signal: AbortSignal): Response {
	if (!timer) watch();
	const encoder = new TextEncoder();
	let stop: (() => void) | undefined;
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			const send = (text: string) => {
				try {
					controller.enqueue(encoder.encode(text));
				} catch {
					stop?.();
				}
			};
			const tell = () => send("data: change\n\n");
			// Something has to pass now and then, or a proxy or a sleeping laptop drops the line.
			const beat = setInterval(() => send(": still here\n\n"), 25_000);
			stop = () => {
				clearInterval(beat);
				listeners.delete(tell);
			};
			listeners.add(tell);
			signal.addEventListener("abort", stop, { once: true });
			send("retry: 3000\n\n");
		},
		cancel: () => stop?.(),
	});
	return new Response(body, {
		headers: {
			"content-type": "text/event-stream",
			"cache-control": "no-store",
			"x-accel-buffering": "no",
		},
	});
}
