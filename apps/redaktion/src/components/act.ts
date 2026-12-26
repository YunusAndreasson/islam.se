import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { inWords, troubleOf } from "../desk/trouble.ts";
import { type Answer, fetchToday } from "../server/desk.ts";

type Told = Parameters<typeof toast>;

/** Run a change, show what the desk says if it refuses, and load the page's data again. */
export function useAct() {
	const router = useRouter();
	const running = useRef(false);
	const [busy, setBusy] = useState(false);
	const [problem, setProblem] = useState("");
	const run = useCallback(
		async <T extends object>(change: () => Promise<Answer<T>>, told?: Told): Promise<T | null> => {
			// A held key or a second click asks for the same thing again before the first is done.
			if (running.current) return null;
			running.current = true;
			setBusy(true);
			setProblem("");
			try {
				const result = await change();
				if (!result) throw new Error();
				if (result.error !== undefined) {
					setProblem(result.error);
					return null;
				}
				await router.invalidate();
				if (told) toast(...told);
				return result as T;
			} catch (error) {
				setProblem(inWords(error));
				return null;
			} finally {
				running.current = false;
				setBusy(false);
			}
		},
		[router],
	);
	/** A way back, for the message that says it is done. The box it came from may be gone by then. */
	const undo = useCallback(
		(change: () => Promise<Answer>): Told[1] => ({
			duration: 10_000,
			action: {
				label: "Undo",
				onClick: async () => {
					try {
						const result = await change();
						if (result?.error) toast.error(result.error);
						await router.invalidate();
					} catch (error) {
						toast.error(inWords(error));
					}
				},
			},
		}),
		[router],
	);
	return { run, undo, busy, problem };
}

// ─── Words that are not sent yet ─────────────────────────────────────────────

/** What this browser keeps under a name. A browser that keeps nothing is no reason to stop. */
export const kept = {
	read(name: string): unknown {
		try {
			return JSON.parse(localStorage.getItem(`desk:${name}`) ?? "null");
		} catch {
			return null;
		}
	},
	write(name: string, value: unknown): void {
		try {
			if (value === null) localStorage.removeItem(`desk:${name}`);
			else localStorage.setItem(`desk:${name}`, JSON.stringify(value));
		} catch {
			// Full or closed. The words are still in the box.
		}
	},
};

/**
 * Words the owner has begun on. They outlive another page, a reload and a closed browser,
 * until they are sent and `forget` is called, or the box is as it was from the start.
 */
export function useDraft<T>(name: string, first: T): [T, (value: T) => void, () => void] {
	const [value, setValue] = useState(first);
	const plain = JSON.stringify(first);
	useLayoutEffect(() => {
		const words = kept.read(name);
		if (words !== null) setValue(words as T);
	}, [name]);
	const write = useCallback(
		(next: T) => {
			setValue(next);
			kept.write(name, JSON.stringify(next) === plain ? null : next);
		},
		[name, plain],
	);
	const forget = useCallback(() => kept.write(name, null), [name]);
	return [value, write, forget];
}

// ─── The line to the desk ────────────────────────────────────────────────────

const LINE = "line";
/** Say that the line is down, in a corner where it covers neither the text nor the tabs. */
function tellOf(error: unknown): void {
	const session = troubleOf(error) === "session";
	toast.warning(
		session ? "You have been logged out" : "The desk cannot be reached. It keeps trying.",
		{
			id: LINE,
			duration: Number.POSITIVE_INFINITY,
			position: matchMedia("(width >= 64rem)").matches ? "bottom-right" : undefined,
			closeButton: true,
			description: "What you write stays on this page.",
			action: session
				? { label: "Log in", onClick: () => window.open("/login", "_blank", "noopener") }
				: undefined,
		},
	);
}

/**
 * Keep the page current while the desk works. A browser has six lines to one server, and
 * each open page would hold one for good, so only a page that is looked at keeps its line.
 */
export function useLive() {
	const router = useRouter();
	useEffect(() => {
		let events: EventSource | undefined;
		let soon: ReturnType<typeof setTimeout> | undefined;
		let again: ReturnType<typeof setTimeout> | undefined;
		// Once is enough for each time the line goes down.
		let told = false;
		const reload = () => {
			clearTimeout(soon);
			soon = setTimeout(async () => {
				try {
					// Ask first: a page that fails to load would take the place of what is on screen.
					await fetchToday();
					if (told) toast.dismiss(LINE);
					told = false;
					await router.invalidate();
				} catch (error) {
					if (told || document.visibilityState !== "visible") return;
					told = true;
					tellOf(error);
				}
			}, 250);
		};
		const close = () => {
			clearTimeout(again);
			events?.close();
			events = undefined;
		};
		const connect = () => {
			close();
			if (document.visibilityState !== "visible") return;
			events = new EventSource("/api/events");
			events.onmessage = reload;
			// The line may have been down for hours, or the page out of sight.
			events.onopen = reload;
			events.onerror = () => {
				reload();
				clearTimeout(again);
				again = setTimeout(connect, 5000);
			};
		};
		connect();
		document.addEventListener("visibilitychange", connect);
		window.addEventListener("online", connect);
		return () => {
			document.removeEventListener("visibilitychange", connect);
			window.removeEventListener("online", connect);
			clearTimeout(soon);
			close();
		};
	}, [router]);
}

// ─── Keys ────────────────────────────────────────────────────────────────────

const TYPING = "input, textarea, select, [contenteditable]";
const OPEN = "[role=dialog], [role=menu], [role=listbox]";

/** Whether a key belongs to something else: a box being written in, or what lies on top. */
export const isElsewhere = (event: KeyboardEvent) =>
	event.metaKey ||
	event.ctrlKey ||
	event.altKey ||
	event.defaultPrevented ||
	Boolean((event.target as Element | null)?.closest?.(TYPING)) ||
	document.querySelector(OPEN) !== null;

/** Single keys for the page in front. One that answers false has left the key alone. */
export function useKeys(keys: Record<string, () => unknown>) {
	const latest = useRef(keys);
	latest.current = keys;
	useEffect(() => {
		const press = (event: KeyboardEvent) => {
			if (isElsewhere(event)) return;
			const act = latest.current[event.key.toLowerCase()];
			if (act && act() !== false) event.preventDefault();
		};
		document.addEventListener("keydown", press);
		return () => document.removeEventListener("keydown", press);
	}, []);
}

/**
 * J and K walk a list from anywhere. The arrows do so only from within the list, since
 * everywhere else they scroll what is being read.
 */
export function useWalk(row: string, step: (by: 1 | -1) => void) {
	const within = (by: 1 | -1) => () => (document.activeElement?.closest(row) ? step(by) : false);
	useKeys({
		j: () => step(1),
		k: () => step(-1),
		arrowdown: within(1),
		arrowup: within(-1),
	});
}

/** Keep the row of what is in hand in view, and the focus on it for one who walks with the arrows. */
export function useFollowed(row: string) {
	useEffect(() => {
		// The router puts the page back at its top after this, so the row waits its turn.
		const frame = requestAnimationFrame(() => {
			const now = document.querySelector<HTMLElement>(row);
			now?.scrollIntoView({ block: "nearest" });
			const from = document.activeElement;
			if (
				now &&
				from !== now &&
				from?.parentElement?.parentElement === now.parentElement?.parentElement
			)
				now.focus({ preventScroll: true });
		});
		return () => cancelAnimationFrame(frame);
	}, [row]);
}
