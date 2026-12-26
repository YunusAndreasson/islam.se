// The client half of the news surfaces.
//
// It has two jobs, and which one it does depends on what the page already has:
//
//   /            renders the news bar under the lead from scratch. Nothing on
//                the front page is edge-injected — the homepage is this site's
//                most important document and it does not get a fetch-dependent
//                Function in front of it.
//
//   /nyheter/    normally has nothing to do: `functions/nyheter/index.js`
//                already rendered the list at the edge. It re-labels the
//                relative timestamps against the reader's own clock (the edge
//                render may have been cached for minutes), resolves a
//                `#nyhet-…` deep link, and fills the list itself only if the
//                edge fetch failed.
//
// Boots through onPage (page.ts), not on `DOMContentLoaded`: Base.astro ships
// <ClientRouter />, and a listener bound only to first load silently stops
// firing after the reader's first in-site navigation.

import {
	FEED_URL,
	FONSTER_H,
	inomFonster,
	listaHtml,
	parseFeed,
	RAIL_ANTAL,
	rangordna,
	statusHtml,
	tidsetiketter,
} from "../../functions/nyheter/_nyheter.js";
import { copyText, flashText } from "./clipboard";
import { onPage } from "./page";

/** The payload shape is declared once, as a JSDoc typedef beside the renderer. */
type Nyhet = import("../../functions/nyheter/_nyheter.js").Nyhet;

/** How long the feed may take before the bar gives up on it, as on a failure. */
const GE_UPP_MS = 8000;

/** One request feeds both surfaces and belongs to the current Astro page. A request that
 *  hangs is given up like one that fails, so the bar is taken out instead of being held,
 *  empty and busy, for as long as the connection does. */
function hamta(signal: AbortSignal): Promise<Nyhet[] | null> {
	const timeout = AbortSignal.timeout(GE_UPP_MS);
	return (
		fetch(FEED_URL, {
			headers: { accept: "application/json" },
			signal: AbortSignal.any([signal, timeout]),
		})
			.then((r) => (r.ok ? r.json() : null))
			.then(parseFeed)
			// A blocked or failed cross-origin fetch is an ordinary outcome here —
			// a content blocker is enough to cause it — and it must degrade to "no
			// news", never to a console full of errors on the front page.
			.catch(() => null)
	);
}

/** Re-label the relative times against the clock in front of the reader. The
 *  edge render can be up to five minutes old, and "för 2 timmar sedan" that is
 *  quietly wrong is worse than no relative time at all. */
function uppdateraTider(rot: ParentNode): void {
	const nu = Date.now();
	for (const el of rot.querySelectorAll<HTMLElement>(".nyhet-relativ")) {
		const iso = el.dataset.datum;
		if (!iso) continue;
		el.textContent = tidsetiketter({ datum: iso }, nu).relativ;
	}
}

function fyll(lista: HTMLElement, artiklar: Nyhet[], variant: "rail" | "full"): void {
	lista.innerHTML = listaHtml(artiklar, { variant, now: Date.now() });
	lista.removeAttribute("aria-busy");
}

/** The count and the freshness line above the list. Only /nyheter/ carries it —
 *  the rail states neither, because it is openly a selection and a count of a
 *  selection answers nothing. */
function fyllStatus(artiklar: Nyhet[]): void {
	const status = document.getElementById("nyheter-status");
	if (!status) return;
	const html = statusHtml(artiklar, Date.now());
	if (!html) return;
	status.innerHTML = html;
	status.hidden = false;
}

/** The deep link. A shared `/nyheter/#nyhet-<slug>` outlives the item it points
 *  at — the payload holds 48h and the list shows 24 — so the miss is designed
 *  for rather than left to 404 into silence: the reader is handed the same
 *  story on zuhd.news, where it keeps a permanent home. */
function losUppLank(signal: AbortSignal): void {
	const hash = location.hash;
	document.querySelector(".nyhet--utpekad")?.classList.remove("nyhet--utpekad");
	const notis = document.getElementById("nyheter-passerad");
	if (notis) notis.hidden = true;
	if (!hash.startsWith("#nyhet-")) return;
	const slug = hash.slice("#nyhet-".length);
	// zuhd's slugs are `YYYY-MM-DD-kebab-case` and nothing else. Validating here
	// rather than escaping keeps a hand-edited hash out of both the id lookup
	// and the zuhd.news URL built from it below.
	if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(slug)) return;
	const traff = document.getElementById(`nyhet-${slug}`);
	if (traff) {
		// No behaviour of its own: html's scroll-behavior eases it, except for a reader who
		// asked for less motion, which an explicit "smooth" here overrode.
		traff.scrollIntoView({ block: "center", behavior: "instant" });
		traff.classList.add("nyhet--utpekad");
		markeraTillfalligt(traff, signal);
		return;
	}
	if (!notis) return;
	const lank = notis.querySelector("a");
	if (lank) lank.setAttribute("href", `https://zuhd.news/s/${slug}`);
	notis.hidden = false;
}

/**
 * The landing mark is a signal, not a state.
 *
 * It answers one question — "which of these fifty near-identical notices did the
 * link mean?" — and once the reader has started reading, it has been answered.
 * Left on, it becomes an unexplained tinted band that outlives its own meaning,
 * which is precisely how it reads to someone who did not watch the page arrive.
 *
 * Cleared on the reader's first deliberate move. Deliberately NOT on `scroll`:
 * the smooth `scrollIntoView` above fires scroll events itself, so a scroll
 * listener would erase the mark before the reader ever saw it. `wheel`,
 * `touchstart`, `pointerdown` and `keydown` are the reader and only the reader.
 */
function markeraTillfalligt(el: HTMLElement, signal: AbortSignal): void {
	const rensa = () => el.classList.remove("nyhet--utpekad");
	for (const typ of ["wheel", "touchstart", "pointerdown", "keydown"] as const) {
		window.addEventListener(typ, rensa, { once: true, passive: true, signal });
	}
}

/** Upgrade the share anchors. Delegated once per list rather than bound per
 *  row, because the rows can be replaced under us: the edge renders them, and a
 *  failed edge fetch means the client re-renders the lot. */
function kopplaDelning(rot: HTMLElement): void {
	if (rot.dataset.delningKopplad === "1") return;
	rot.dataset.delningKopplad = "1";
	rot.addEventListener("click", (e) => {
		const lank = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>("[data-dela]");
		if (!lank) return;
		const url = new URL(lank.getAttribute("href") ?? "", location.href).href;
		const titel = lank.closest("li")?.querySelector(".nyhet-titel")?.textContent ?? "";
		const tillbaka = () => {
			// The anchor's own behaviour is the fallback throughout: the fragment
			// lands in the address bar and the link has still done its job.
			location.hash = `#nyhet-${lank.dataset.dela}`;
		};
		e.preventDefault();
		if (navigator.share) {
			navigator.share({ title: titel, url }).catch(tillbaka);
			return;
		}
		void copyText(url).then((kopierad) => {
			if (kopierad) flashText(lank, "Kopierad");
			else tillbaka();
		});
	});
}

// Observe the SVG itself. Narrow screens give it no layout box, so the map
// module stays unloaded until a desktop-sized globe approaches the viewport.
function visaGlober(full: HTMLElement, signal: AbortSignal): void {
	const glober = full.querySelectorAll(".nyhet-glob");
	if (!(glober.length && "IntersectionObserver" in window)) return;

	const paths = new Map<string, string>();
	const draw = async (glob: Element) => {
		const { kustlinje } = await import("../lib/nyheter-glob");
		if (signal.aborted) return;
		const lat = Number(glob.getAttribute("data-lat"));
		const lng = Number(glob.getAttribute("data-lng"));
		const key = `${lat},${lng}`;
		const d = paths.get(key) ?? kustlinje(lat, lng);
		if (!d) return;
		paths.set(key, d);
		glob.querySelector("path")?.setAttribute("d", d);
	};
	const observer = new IntersectionObserver(
		(entries) => {
			for (const { target, isIntersecting } of entries) {
				if (!isIntersecting) continue;
				observer.unobserve(target);
				// A failed optional import leaves the text-only feed intact.
				draw(target).catch(() => observer.disconnect());
			}
		},
		{ rootMargin: "400px 0px" },
	);
	for (const glob of glober) observer.observe(glob);
	signal.addEventListener("abort", () => observer.disconnect(), { once: true });
}

function aktiveraFlode(full: HTMLElement, signal: AbortSignal): void {
	kopplaDelning(full);
	visaGlober(full, signal);
	const knapp = full.querySelector<HTMLButtonElement>(".nyheter-indexlista button");
	if (knapp) {
		knapp.hidden = false;
		knapp.addEventListener(
			"click",
			() => {
				const open = knapp.getAttribute("aria-expanded") !== "true";
				knapp.setAttribute("aria-expanded", String(open));
				knapp.textContent = open ? "Dölj rubriker" : "Visa rubriker";
			},
			{ signal },
		);
	}
	window.addEventListener("hashchange", () => losUppLank(signal), { signal });
	losUppLank(signal);
}

async function boot(signal: AbortSignal): Promise<void> {
	const rail = document.querySelector<HTMLElement>('[data-nyheter="rail"]');
	const full = document.querySelector<HTMLElement>('[data-nyheter="full"]');
	if (!(rail || full)) return;

	// The edge already did the work: nothing to fetch, nothing to paint.
	if (full && full.dataset.nyheterKalla === "edge") {
		// The status line carries a `.nyhet-relativ` of its own, and it is outside
		// the list — so the re-labelling has to run over the section, not the <ol>.
		uppdateraTider(document);
		aktiveraFlode(full, signal);
		return;
	}

	if (full) document.getElementById("nyheter-sektion")?.removeAttribute("hidden");
	const artiklar = await hamta(signal);
	// Cancellation can race with a fulfilled response. Never paint into a later page.
	if (signal.aborted) return;
	const iFonster = artiklar ? inomFonster(artiklar, Date.now(), FONSTER_H) : [];

	if (rail) {
		// Lead with the highest-ranked selection. The supporting headlines run newest first.
		const ram = document.getElementById("nyheter-rail");
		if (iFonster.length > 0) {
			const [lead, ...rest] = rangordna(iFonster).slice(0, RAIL_ANTAL);
			if (lead) fyll(rail, [lead, ...inomFonster(rest, Date.now(), FONSTER_H)], "rail");
			ram?.setAttribute("data-lage", "klar");
		} else {
			ram?.setAttribute("data-lage", "tom");
		}
	}

	if (full) {
		if (iFonster.length > 0) {
			fyll(full, iFonster, "full");
			fyllStatus(iFonster);
			aktiveraFlode(full, signal);
		} else {
			full.removeAttribute("aria-busy");
			const id = artiklar === null ? "nyheter-tom" : "nyheter-stilla";
			document.getElementById(id)?.removeAttribute("hidden");
			if (artiklar !== null) losUppLank(signal);
		}
	}
}

onPage((signal) => {
	void boot(signal);
});
