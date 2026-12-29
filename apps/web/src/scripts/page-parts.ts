/**
 * WHAT THE READER SEES IS LAID OUT FIRST, the rest of the page a moment later.
 *
 * An essay is twenty screens tall on a phone, and the browser styled and laid out all of
 * them before it could show the first: 0.5 to 1.2 s of a mid-range phone's time, once when
 * the page came, again for each web font that landed, and again in every tap to a new page
 * (traced 2026-12-28). The stylesheet therefore lets the browser skip the parts under the
 * first screens (layout.css, »The page below the fold«). They hold a rough height and are
 * laid out when the reader comes near.
 *
 * A rough height is a wrong one, so this lays the parts out for good as soon as the browser
 * has nothing better to do, a few at a time, from the top. Within a second or two the page
 * is exactly the page it would have been. Whatever needs the true heights before that asks
 * for them with `layOutPage()`: a jump inside the page, the resume offer.
 *
 * Where the reader does not begin at the top there is nothing to gain and a place to lose,
 * so a page reached with a #fragment, by Back or by a reload is whole from the start
 * (`data-whole` on <html>: Base.astro on arrival, page-swap.ts between pages).
 */
import type { TransitionBeforeSwapEvent } from "astro:transitions/client";
import { whenIdle } from "./idle";
import { onPage } from "./page";

/** The parts that may wait. layout.css names the same ones; page-parts.test.ts holds the two
 *  together. */
export const PARTS =
	".article-body > :nth-child(n + 8), .reading > :not(article), .page-section:not(.page-section--first), .card-list > :nth-child(n + 9), .site-footer";

/** When a round of layout begins nothing more, in ms. The part it is on may take 40 more on a
 *  phone (a long paragraph), and past 50 in one piece a hand on the screen notices. */
const ROUND = 12;
/** How much is laid out between two looks at the clock, which itself costs a layout.
 *  Characters, with an element counted as thirty of them. */
const STEP = 500;
const weight = (part: HTMLElement): number =>
	(part.textContent?.length ?? 0) + 30 * part.getElementsByTagName("*").length;
/** The rows of the lists that are 100 to 240 ms of a phone's time in one piece: the notes
 *  under an essay, the archive on /essaer/, the findings on /ai-barometern/. */
const ROWS =
	".footnotes-relocated > ol > li, .title-index > li, .abm-report-finding, .abm-changes > li, .spans > .disclosure";

let waiting: HTMLElement[] = [];

const layOut = (part: HTMLElement): void => {
	part.style.setProperty("content-visibility", "visible");
};

/** The rows of a long list in a part, set to wait in their turn. Never in a part the reader
 *  has already come to: its rows are on the screen. */
function rowsOf(part: HTMLElement): HTMLElement[] {
	if (part.style.contentVisibility === "visible") return [];
	const rows = [...part.querySelectorAll<HTMLElement>(ROWS)];
	for (const row of rows) {
		row.style.setProperty("contain-intrinsic-block-size", "auto 4rem");
		row.style.setProperty("content-visibility", "auto");
	}
	return rows;
}

/** True once every part has its real height, so that a measured fraction of the page is one. */
export const pageIsWhole = (): boolean => waiting.length === 0;

/** Lays out what is left, at once. */
export function layOutPage(): void {
	for (const part of waiting) layOut(part);
	waiting = [];
}

/** Lays out parts from the top until `ms` have gone. */
function layOutFor(ms: number): void {
	const start = performance.now();
	let step = 0;
	while (performance.now() - start < ms) {
		const part = waiting.shift();
		if (!part) return;
		const rows = part.matches(ROWS) ? [] : rowsOf(part);
		waiting.unshift(...rows);
		layOut(part);
		if (rows.length === 0) step += weight(part);
		if (step < STEP && waiting.length > 0) continue;
		step = 0;
		// Asked for here, so that the clock above sees what it cost.
		part.getBoundingClientRect();
	}
}

export function initPageParts(): void {
	// A jump inside the page goes to where the target is, not to where it was guessed to be.
	document.addEventListener(
		"click",
		({ target }) => {
			const link = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
			if (link?.hash && link.pathname === location.pathname) layOutPage();
		},
		{ capture: true },
	);
	// Paper has no first screen. The stylesheet's own rule stops at the screen, the rows' does not.
	addEventListener("beforeprint", layOutPage);

	// Between two pages the first frame is all that counts, and the browser lays out a screen
	// and a half below it as well: a third of the work of a tap on a phone (traced 2026-12-29).
	// So what stands under the first screen is held back until that frame has been painted.
	let transition: ViewTransition | undefined;
	document.addEventListener("astro:before-swap", (event) => {
		transition = (event as TransitionBeforeSwapEvent).viewTransition;
	});
	const holdBack = (shown: ViewTransition) => {
		const under = innerHeight * 1.1;
		const held = [...document.querySelectorAll<HTMLElement>(`${PARTS}, .home-movement`)].filter(
			(part) =>
				part.getBoundingClientRect().top > under &&
				getComputedStyle(part).contentVisibility === "auto",
		);
		for (const part of held) part.style.setProperty("content-visibility", "hidden");
		const release = () => {
			for (const part of held)
				if (part.style.contentVisibility === "hidden")
					part.style.removeProperty("content-visibility");
		};
		shown.ready.catch(() => undefined).then(() => requestAnimationFrame(() => setTimeout(release)));
	};

	onPage((signal) => {
		waiting = document.documentElement.hasAttribute("data-whole")
			? []
			: [...document.querySelectorAll<HTMLElement>(PARTS)];
		if (transition && !document.documentElement.hasAttribute("data-whole")) holdBack(transition);
		transition = undefined;
		if (waiting.length === 0) return;

		// The reader got there first: this part has been laid out for them, so let it stay.
		document.addEventListener(
			"contentvisibilityautostatechange",
			(event) => {
				const { skipped, target } = event as ContentVisibilityAutoStateChangeEvent;
				if (!(skipped || !(target instanceof HTMLElement)) && waiting.includes(target))
					layOut(target);
			},
			{ capture: true, signal },
		);

		const round = () => {
			if (signal.aborted) return;
			layOutFor(ROUND);
			if (waiting.length > 0) whenIdle(round);
		};
		// After the fonts and the pictures of the first screen, and after a page's own motion
		// between two pages: the router says so for both.
		document.addEventListener("astro:page-load", () => setTimeout(() => whenIdle(round), 400), {
			once: true,
			signal,
		});
	});
}
