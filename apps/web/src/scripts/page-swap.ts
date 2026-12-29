/**
 * THE OLD PAGE LEAVES BEFORE ANYTHING IT IS STYLED BY CHANGES.
 *
 * The router swaps the attributes of <html>, then the head, then the body. Taking the old
 * body out makes the browser bring that body up to date one last time, and by then it wears
 * the next page's stylesheet: every element of a page nobody will see again was restyled
 * and laid out, some 220 ms of the 800 ms swap on a phone (traced 2026-12-28).
 *
 * Here the bodies change places first, so the only page the new attributes and stylesheet
 * are worked out for is the new one. All of it happens in one task, before anything is
 * painted. The steps are the router's own (`swapFunctions`), in another order.
 *
 * Two things the router's steps leave undone are done here as well:
 *
 *   What the head script stamped on <html> before the first paint (the chosen theme, the
 *   platform, that scripts run: Base.astro) goes along. The router takes the new document's
 *   attributes as they were served, and the stamps came back only after the page had been
 *   laid out, which for a reader with a theme of their own was a page worked out in two.
 *
 *   The stylesheets stand in the new page's order. The router keeps those both pages have
 *   (lib/shared-styles.ts) and appends the rest behind them, and a page's own CSS may begin
 *   before the shared part.
 */
import { swapFunctions, type TransitionBeforeSwapEvent } from "astro:transitions/client";

const STAMPS = ["data-js", "data-theme", "data-platform", "data-kbd"];

const sheetsOf = (page: Document): HTMLStyleElement[] => [...page.head.querySelectorAll("style")];

/** Puts the stylesheets in the given order by moving those that came with this page. The kept
 *  ones stay where they are: a sheet that is moved is read again. */
function orderSheets(inOrder: string[]): void {
	const here = new Map(sheetsOf(document).map((sheet) => [sheet.textContent ?? "", sheet]));
	let next: HTMLStyleElement | undefined;
	for (const text of inOrder.toReversed()) {
		const sheet = here.get(text);
		if (!sheet) continue;
		if (next && sheet.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_PRECEDING)
			next.before(sheet);
		next = sheet;
	}
}

export function initPageSwap(): void {
	document.addEventListener("astro:before-swap", (event) => {
		const { newDocument, navigationType, to } = event as TransitionBeforeSwapEvent;
		const next = newDocument.documentElement;
		for (const stamp of STAMPS) {
			const value = document.documentElement.getAttribute(stamp);
			if (value !== null) next.setAttribute(stamp, value);
		}
		// Not begun at the top: every part above the reader has to have its height
		// (page-parts.ts). On the way back the browser is on the entry returned to already.
		const { scrollY } = (history.state ?? {}) as { scrollY?: number };
		if (to.hash || (navigationType === "traverse" && scrollY !== 0)) next.dataset.whole = "";
		(event as TransitionBeforeSwapEvent).swap = () => {
			swapFunctions.deselectScripts(newDocument);
			const restoreFocus = swapFunctions.saveFocus();
			// Let go of the pressed link while the old page is still in order. Removing it with the
			// focus on it makes the browser bring half-moved elements up to date first.
			const focused = document.activeElement;
			if (focused instanceof HTMLElement && !focused.closest("[data-astro-transition-persist]"))
				focused.blur();
			swapFunctions.swapBodyElement(newDocument.body, document.body);
			swapFunctions.swapRootAttributes(newDocument);
			const inOrder = sheetsOf(newDocument).map(({ textContent }) => textContent ?? "");
			swapFunctions.swapHeadElements(newDocument);
			orderSheets(inOrder);
			restoreFocus();
		};
	});
}
