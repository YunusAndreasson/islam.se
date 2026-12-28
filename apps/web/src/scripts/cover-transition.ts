/**
 * The photograph a reader presses becomes the essay's cover or the answer's picture, and
 * returns to its card on the way back. The motion is CSS (layout.css, »The photograph travels«); this names the
 * two frames for the browser's view transition. Names are set through the CSSOM because
 * the CSP refuses the inline styles `transition:name` emits.
 *
 * A frame is named only while it is on screen: a picture flying in from below the fold
 * says nothing about where the reader came from.
 */
import type {
	TransitionBeforePreparationEvent,
	TransitionBeforeSwapEvent,
} from "astro:transitions/client";

const COVER = ".article-hero-frame, .svar-hero-frame";
const FRAME = ".media-frame";

const pathOf = (link: Element | null | undefined): string | undefined =>
	link instanceof HTMLAnchorElement ? link.pathname : undefined;

function onScreen(frame: Element): boolean {
	const { top, bottom, width } = frame.getBoundingClientRect();
	return width > 0 && bottom > 0 && top < innerHeight;
}

/** The picture of the card a link belongs to: the nearest frame around it, unless that
 *  frame links somewhere else (a rail title stands beside the lead's photograph). */
function cardFrame(link: Element, path: string): HTMLElement | null {
	for (let el: Element | null = link; el && el !== document.body; el = el.parentElement) {
		const frames = el.querySelectorAll<HTMLElement>(FRAME);
		if (frames.length > 1) return null;
		const [frame] = frames;
		if (!frame) continue;
		const target = pathOf(frame.closest("a"));
		return target === undefined || target === path ? frame : null;
	}
	return null;
}

function findCard(path: string): HTMLElement | null {
	for (const link of document.querySelectorAll<HTMLAnchorElement>("main a[href]")) {
		if (link.pathname !== path) continue;
		const frame = cardFrame(link, path);
		if (frame && onScreen(frame)) return frame;
	}
	return null;
}

/** The frame the next page's picture grows out of, from the press until the swap. */
let leaving: HTMLElement | null = null;

export const coverTravels = (): boolean => leaving !== null;

export function initCoverTransition(): void {
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	let picture: string | undefined;

	document.addEventListener("astro:before-preparation", (event) => {
		const { sourceElement, to } = event as TransitionBeforePreparationEvent;
		leaving?.style.removeProperty("view-transition-name");
		leaving = null;
		if (reduced.matches) return;
		const link = sourceElement?.closest("a");
		const card = link ? cardFrame(link, to.pathname) : null;
		const cover = document.querySelector<HTMLElement>(COVER);
		const frame = card ?? cover;
		if (!(frame && onScreen(frame))) return;
		leaving = frame;
		picture = frame.querySelector("img")?.currentSrc;
		frame.style.setProperty("view-transition-name", "cover");
	});

	document.addEventListener("astro:before-swap", (event) => {
		const { from, viewTransition } = event as TransitionBeforeSwapEvent;
		if (!leaving) return;
		const wasCover = leaving.matches(COVER);
		leaving = null;
		document.addEventListener(
			"astro:after-swap",
			() => {
				const arriving =
					(wasCover ? null : document.querySelector<HTMLElement>(COVER)) ??
					(wasCover ? findCard(from.pathname) : null);
				if (!(arriving && onScreen(arriving))) return;
				arriving.style.setProperty("view-transition-name", "cover");
				// The picture is the motion; the page under it does not move too (layout.css).
				const root = document.documentElement;
				root.dataset.cover = "";
				// The larger file is still on its way: the one the reader was looking at
				// stands in the frame until it lands.
				const img = arriving.querySelector("img");
				const standIn = Boolean(picture && img && !img.complete);
				if (standIn) {
					arriving.style.setProperty(
						"background",
						`url(${JSON.stringify(picture)}) center / cover`,
					);
					// Until it is decoded, not only loaded: between the two the frame is empty.
					void img
						?.decode()
						.catch(() => undefined)
						.then(() => arriving.style.removeProperty("background"));
				}
				viewTransition.finished.finally(() => {
					arriving.style.removeProperty("view-transition-name");
					delete root.dataset.cover;
				});
			},
			{ once: true },
		);
	});
}
