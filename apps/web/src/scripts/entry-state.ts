/**
 * A LIST IS AS THE READER LEFT IT. Back to a filtered list used to be back to the whole of
 * it: the router builds the page anew, where a browser of its own accord would have kept
 * the words in the field and the view that was chosen (its back/forward cache does).
 *
 * What a page has been set to is therefore written into its own history entry as the reader
 * leaves it, and read when they come back to that entry. A new visit has a new entry and
 * starts clean. A page whose state is worth sharing has it in its address instead
 * (/moskeer/, scripts/moskeer-view.ts).
 */
import type { TransitionBeforePreparationEvent } from "astro:transitions/client";

interface Kept<T> {
	value: T;
	top: number;
}

/**
 * Call from `onPage`, once the page's controls are bound. `read` gives the present setting,
 * or undefined when there is nothing to keep; `restore` puts a kept one back.
 */
export function keepInEntry<T>(
	name: string,
	read: () => T | undefined,
	restore: (value: T) => void,
	signal: AbortSignal,
): void {
	const kept = (history.state as Record<string, Kept<T>> | null)?.[name];
	if (kept) {
		restore(kept.value);
		// The router scrolled before the list had its length back.
		scrollTo({ top: kept.top, behavior: "instant" });
	}
	document.addEventListener(
		"astro:before-preparation",
		(event) => {
			// On the way back or forward the browser is already on the other page's entry.
			if ((event as TransitionBeforePreparationEvent).navigationType === "traverse") return;
			const value = read();
			const entry = value === undefined ? undefined : { value, top: scrollY };
			history.replaceState({ ...history.state, [name]: entry }, "");
		},
		{ signal },
	);
}
