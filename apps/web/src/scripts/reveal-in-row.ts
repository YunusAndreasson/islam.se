/** Reveal a choice without moving the page or an outer scroller. */
export function revealInRow(row: HTMLElement, tab: HTMLElement): void {
	if (row.scrollWidth <= row.clientWidth) return;
	const style = getComputedStyle(row);
	const bounds = row.getBoundingClientRect();
	const start = bounds.left + Number.parseFloat(style.paddingInlineStart);
	const end = bounds.right - Number.parseFloat(style.paddingInlineEnd);
	const box = tab.getBoundingClientRect();
	// The easing is the row's scroll-behavior (layout.css), off for reduced motion.
	if (box.left < start) row.scrollBy({ left: box.left - start });
	else if (box.right > end) row.scrollBy({ left: box.right - end });
}
