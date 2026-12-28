import { revealInRow } from "./reveal-in-row";

/** Marks the chip whose section is being read and keeps it in view in the row. The anchors
 *  work without it. Returns the cleanup: the observer holds the sections it watches. */
export function bindSectionNav(nav: HTMLElement): (() => void) | undefined {
	const row = nav.querySelector("ul");
	const chips = new Map(
		Array.from(nav.querySelectorAll<HTMLAnchorElement>("a"), (a) => [a.hash.slice(1), a]),
	);
	let current: HTMLAnchorElement | undefined;

	const obs = new IntersectionObserver(
		(entries) => {
			for (const { isIntersecting, target } of entries) {
				const chip = chips.get(target.id);
				if (!chip) continue;
				if (!isIntersecting) {
					// Out of the last section into something the row does not name (the opening, the
					// page's foot): nothing is marked, instead of a section left behind.
					if (chip === current) {
						chip.removeAttribute("aria-current");
						current = undefined;
					}
					continue;
				}
				if (chip === current) continue;
				current?.removeAttribute("aria-current");
				current = chip;
				chip.setAttribute("aria-current", "true");
				if (row && !nav.hidden && !nav.matches(":focus-within")) revealInRow(row, chip);
			}
		},
		// Trip when a heading reaches the upper third of the viewport.
		{ rootMargin: "-30% 0px -65% 0px" },
	);
	for (const id of chips.keys()) {
		const section = document.getElementById(id);
		if (section) obs.observe(section);
	}
	return () => obs.disconnect();
}
