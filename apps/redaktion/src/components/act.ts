import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Answer } from "../server/desk.ts";

/** Run a change, show what the desk says if it refuses, and load the page's data again. */
export function useAct() {
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const [problem, setProblem] = useState("");
	const run = useCallback(
		async <T extends object>(
			change: () => Promise<Answer<T>>,
			told?: Parameters<typeof toast>,
		): Promise<T | null> => {
			setBusy(true);
			setProblem("");
			try {
				const result = await change();
				if (result.error !== undefined) {
					setProblem(result.error);
					return null;
				}
				await router.invalidate();
				if (told) toast(...told);
				return result as T;
			} catch (error) {
				setProblem(error instanceof Error ? error.message : "The desk did not answer. Try again.");
				return null;
			} finally {
				setBusy(false);
			}
		},
		[router],
	);
	return { run, busy, problem };
}

/** Keep the page current while the desk works. */
export function useLive() {
	const router = useRouter();
	useEffect(() => {
		const events = new EventSource("/api/events");
		let timer: ReturnType<typeof setTimeout> | undefined;
		const reload = () => {
			clearTimeout(timer);
			timer = setTimeout(() => router.invalidate(), 250);
		};
		events.onmessage = reload;
		// After sleep the line may have been down for hours.
		events.onopen = reload;
		return () => {
			clearTimeout(timer);
			events.close();
		};
	}, [router]);
}

const TYPING = "input, textarea, select, [contenteditable]";
const OPEN = "[role=dialog], [role=menu], [role=listbox]";

/** Single keys for the page in front, silent while the owner types or has something open. */
export function useKeys(keys: Record<string, () => void>) {
	const latest = useRef(keys);
	latest.current = keys;
	useEffect(() => {
		const press = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
			if ((event.target as Element | null)?.closest?.(TYPING) || document.querySelector(OPEN))
				return;
			const act = latest.current[event.key.toLowerCase()];
			if (!act) return;
			event.preventDefault();
			act();
		};
		document.addEventListener("keydown", press);
		return () => document.removeEventListener("keydown", press);
	}, []);
}
