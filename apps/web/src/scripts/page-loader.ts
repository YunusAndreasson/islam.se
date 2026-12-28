/**
 * ONE PLACE FETCHES THE NEXT PAGE, and it fetches it once.
 *
 * <ClientRouter /> loads every page with `fetch()`, which costs a phone three things a
 * browser's own navigation has: a head start, the way back, and a sign that the press was
 * heard. This gives them back through the router's documented hook, the `loader` of
 * `astro:before-preparation`.
 *
 *   A HEAD START. The page is asked for when the finger lands and not when it lifts (some
 *   90 ms), or when a mouse rests on a link. The router then takes that same request. A
 *   finger that turns out to be scrolling fires `pointercancel`, and the request is dropped.
 *
 *   THE WAY BACK. Pages the reader has been to are kept in memory, so Back and Forward swap
 *   at once, as the browser's own back/forward cache does. Through the router each Back was
 *   a new request: after a swipe the old page stood there until the network answered.
 *
 *   A SIGN. While a page is on its way the pressed link keeps `data-pending` and <html>
 *   carries `data-loading` (layout.css, »A page on its way«). The browser's own spinner does
 *   not turn for a fetch, so on a slow line a tap looked like a miss.
 *
 * Astro's own prefetch is off (astro.config.ts). It served the router badly: its `hover`
 * strategy fires on a phone 80 ms AFTER the tap, beside the router's own request, and
 * `clientPrerender` readied whole pages the router can never show, because it swaps
 * documents instead of navigating. Measured on production 2026-12-23: a tap in the menu
 * asked for the same page three times.
 */
import type { TransitionBeforePreparationEvent } from "astro:transitions/client";
import { coverTravels } from "./cover-transition";
import { fetchPictures, holdPictures } from "./next-pictures";
import { onPage } from "./page";

export interface Page {
	html: string;
	/** Where it was found: another address than the one asked for, if it was moved. */
	url: string;
	at: number;
}

/** A page fetched ahead stands in for the request this long; after that it is asked for again. */
const FRESH = 30_000;
/** Back and Forward show the page the reader left, up to an hour after it was fetched. */
const RETURN = 60 * 60_000;
/** Pages kept, the least recently used going first. They are some 150 kB of text each. */
const KEEP = 10;

/** A page's address without its fragment: »/a/« and »/a/#b« are one document. */
const pageKey = (url: string | URL): string => {
	const { origin, pathname, search } = new URL(url);
	return origin + pathname + search;
};

async function request(url: string, init: RequestInit): Promise<Page | null> {
	try {
		const response = await fetch(url, init);
		const type = response.headers.get("content-type") ?? "";
		if (!type.startsWith("text/html")) return null;
		const html = await response.text();
		return { html, url: response.redirected ? response.url : url, at: Date.now() };
	} catch {
		// Offline, aborted or refused: the router's own loader gets to try.
		return null;
	}
}

/** The pages in hand and on their way. */
export class PageStore {
	private readonly kept = new Map<string, Page>();
	private readonly flights = new Map<
		string,
		{ page: Promise<Page | null>; controller: AbortController }
	>();

	private keep(key: string, page: Page): void {
		this.kept.delete(key);
		this.kept.set(key, page);
		const [oldest] = this.kept.keys();
		if (this.kept.size > KEEP && oldest !== undefined) this.kept.delete(oldest);
	}

	private inHand(key: string, age: number): Page | undefined {
		const page = this.kept.get(key);
		if (!page || Date.now() - page.at > age) return undefined;
		this.keep(key, page);
		return page;
	}

	private start(url: string, init: RequestInit): Promise<Page | null> {
		const key = pageKey(url);
		const flight = this.flights.get(key);
		if (flight) return flight.page;
		const controller = new AbortController();
		const page = request(key, { ...init, signal: controller.signal }).then((found) => {
			if (this.flights.get(key)?.controller === controller) this.flights.delete(key);
			if (found) this.keep(key, found);
			return found;
		});
		this.flights.set(key, { page, controller });
		return page;
	}

	has(url: string): boolean {
		return this.kept.has(pageKey(url));
	}

	/** Asks for a page the reader seems about to open. True if that took a new request. */
	ahead(url: string, init: RequestInit = {}): boolean {
		const key = pageKey(url);
		if (this.flights.has(key) || this.inHand(key, FRESH)) return false;
		void this.start(url, init);
		return true;
	}

	/** The reader was scrolling, not pressing. */
	drop(url: string): void {
		const key = pageKey(url);
		this.flights.get(key)?.controller.abort();
		this.flights.delete(key);
	}

	/** The page for a navigation. A kept copy also answers when the network does not. */
	async take(url: string, returning: boolean): Promise<Page | null> {
		const key = pageKey(url);
		const page = this.inHand(key, returning ? RETURN : FRESH);
		return page ?? (await this.start(url, {})) ?? this.kept.get(key) ?? null;
	}
}

/** The page a link opens through the router, or undefined for any other link. */
export function pageLink(target: EventTarget | null, here: URL): HTMLAnchorElement | undefined {
	const link = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
	if (!link || link.target || link.hasAttribute("download") || link.origin !== here.origin) return;
	// A tab opens its panel in place (home-tabs.ts), and a file is the browser's to open.
	if (link.getAttribute("role") === "tab" || /\.\w+$/.test(link.pathname)) return;
	return pageKey(link.href) === pageKey(here) ? undefined : link;
}

/** A reader on a metered or very slow line has asked for nothing they did not press. */
function sparing(): boolean {
	const { connection } = navigator as {
		connection?: { saveData?: boolean; effectiveType?: string };
	};
	return Boolean(connection?.saveData || connection?.effectiveType?.includes("2g"));
}

/** The next document, as the router's own loader leaves it. False if it is not the router's. */
function hand(event: TransitionBeforePreparationEvent, page: Page): boolean {
	if (pageKey(page.url) !== pageKey(event.to)) {
		const moved = new URL(page.url);
		if (moved.origin !== event.to.origin) return false;
		moved.hash = event.to.hash;
		event.to = moved;
	}
	const next = new DOMParser().parseFromString(page.html, "text/html");
	if (!next.querySelector('[name="astro-view-transitions-enabled"]')) return false;
	for (const el of next.querySelectorAll("noscript")) el.remove();
	event.newDocument = next;
	return true;
}

/** How long a pointer or the focus rests on a link before its page is asked for. */
const REST = 65;

export function initPageLoader(): void {
	const store = new PageStore();
	const here = () => new URL(location.href);

	// --- the head start ----------------------------------------------------
	/** The page this press asked for, if it was the press that did. */
	let pressed: string | undefined;
	let resting: ReturnType<typeof setTimeout> | undefined;
	const restOn = (target: EventTarget | null) => {
		clearTimeout(resting);
		const link = pageLink(target, here());
		if (link && !sparing()) resting = setTimeout(() => store.ahead(link.href), REST);
	};

	document.addEventListener(
		"pointerdown",
		(event) => {
			const link = event.button === 0 ? pageLink(event.target, here()) : undefined;
			pressed = link && store.ahead(link.href) ? link.href : undefined;
		},
		{ passive: true },
	);
	// iOS gives a link its `:active` only on a page that listens for touches.
	document.addEventListener("touchstart", () => undefined, { passive: true });
	document.addEventListener("pointercancel", () => {
		if (pressed) store.drop(pressed);
		pressed = undefined;
	});
	document.addEventListener(
		"pointerover",
		(event) => {
			if (event.pointerType === "mouse") restOn(event.target);
		},
		{ passive: true },
	);
	document.addEventListener("focusin", ({ target }) => {
		if (target instanceof Element && target.matches(":focus-visible")) restOn(target);
	});

	// The few links a page expects to be followed (`data-page-ahead`) once they are on screen.
	onPage(() => {
		const links = document.querySelectorAll<HTMLAnchorElement>("a[data-page-ahead]");
		if (links.length === 0 || sparing()) return;
		const seen = new IntersectionObserver((entries) => {
			for (const { isIntersecting, target } of entries) {
				if (!isIntersecting) continue;
				seen.unobserve(target);
				store.ahead((target as HTMLAnchorElement).href, { priority: "low" });
			}
		});
		for (const link of links) seen.observe(link);
		return () => seen.disconnect();
	});

	// --- the navigation ----------------------------------------------------
	const root = document.documentElement;
	let pending: Element | undefined;
	const settle = () => {
		delete root.dataset.loading;
		pending?.removeAttribute("data-pending");
		pending = undefined;
	};

	document.addEventListener("astro:before-preparation", (event) => {
		const navigation = event as TransitionBeforePreparationEvent;
		const { from, formData, signal, sourceElement } = navigation;
		settle();
		if (formData) return;
		pending = sourceElement?.closest("a") ?? undefined;
		pending?.setAttribute("data-pending", "");
		root.dataset.loading = "";
		signal.addEventListener("abort", settle, { once: true });

		const routerLoader = navigation.loader;
		navigation.loader = async () => {
			const returning = navigation.navigationType === "traverse";
			const page = await store.take(navigation.to.href, returning);
			if (signal.aborted) return;
			if (!(page && hand(navigation, page))) return routerLoader();
			const pictures = fetchPictures(navigation.newDocument);
			// A photograph on its way to its cover brings its own stand-in: nothing to wait for.
			if (!coverTravels()) await pictures;
		};

		// The page the reader arrived on came as a document and is not in hand. Now that they
		// have moved on inside the site, the way back to it is worth one quiet request.
		document.addEventListener(
			"astro:page-load",
			() => {
				if (!(store.has(from.href) || sparing())) store.ahead(from.href, { priority: "low" });
			},
			{ once: true, signal },
		);
	});
	document.addEventListener("astro:after-swap", settle);
	document.addEventListener("astro:after-swap", holdPictures);
	// Handed to the browser instead (another kind of file): back here, nothing is pending.
	window.addEventListener("pageshow", settle);
}
