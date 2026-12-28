// TABS ON THE FRONT PAGE — one behaviour for every set of them: the essays by ämne
// (AmnenHome), the essäserier (TradarHome) and AI-barometern's findings (BarometerRail),
// all drawn by HomeTabs.astro, which imports this.
//
// The markup is a list of links and a list of panels, and works as that without this
// script: the first panel is served open, the others carry `hidden`, and every tab is a
// real link to the page its panel is a glimpse of. Here the links become a tablist: a
// click (without a modifier, so »open in new tab« still opens the page) or an arrow key
// swaps the panel in place.
//
//   [data-home-tabs]   the set: one tablist and its panels
//   .home-tabs         the tablist (layout.css draws it)
//   [data-tab]         a tab, in the panels' order
//   [data-tab-panel]   a panel; needs an id

import { onPage } from "./page";
import { revealInRow } from "./reveal-in-row";

/** The tab a key moves to from tab `index` of `count`, or undefined for any other key.
 *  Space re-selects the focused tab. */
function keyTarget(key: string, index: number, count: number): number | undefined {
	switch (key) {
		case "ArrowRight":
		case "ArrowDown":
			return (index + 1) % count;
		case "ArrowLeft":
		case "ArrowUp":
			return (index - 1 + count) % count;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		case " ":
			return index;
		default:
			return undefined;
	}
}

function initHomeTabs(signal: AbortSignal): void {
	for (const set of document.querySelectorAll<HTMLElement>("[data-home-tabs]")) {
		const tabs = [...set.querySelectorAll<HTMLAnchorElement>("[data-tab]")];
		const panels = [...set.querySelectorAll<HTMLElement>("[data-tab-panel]")];
		if (tabs.length === 0 || tabs.length !== panels.length) continue;
		const row = set.querySelector<HTMLElement>(".home-tabs");
		if (!row) continue;
		row.setAttribute("role", "tablist");

		let current = -1;
		const select = (index: number, focus = false) => {
			if (index === current) return;
			tabs.forEach((tab, i) => {
				if (current !== -1 && i !== current && i !== index) return;
				const selected = i === index;
				tab.setAttribute("aria-selected", String(selected));
				tab.dataset.selected = String(selected);
				tab.tabIndex = selected ? 0 : -1;
				const panel = panels[i];
				if (panel) panel.hidden = !selected;
			});
			current = index;
			const tab = tabs[index];
			if (focus) tab?.focus({ preventScroll: true });
			if (focus && tab) revealInRow(row, tab);
		};

		tabs.forEach((tab, index) => {
			const panel = panels[index];
			if (!panel) return;
			tab.setAttribute("role", "tab");
			tab.setAttribute("aria-controls", panel.id);
			panel.setAttribute("role", "tabpanel");
			panel.setAttribute("aria-labelledby", tab.id);
			tab.addEventListener(
				"click",
				(event) => {
					if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
					event.preventDefault();
					select(index, true);
				},
				{ signal },
			);
			tab.addEventListener(
				"keydown",
				(event) => {
					if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
					const next = keyTarget(event.key, index, tabs.length);
					if (next === undefined) return;
					event.preventDefault();
					select(next, true);
				},
				{ signal },
			);
		});
		select(0);
	}
}

// As soon as the page is there (page.ts): the router's first page-load waits for every image.
onPage(initHomeTabs);
