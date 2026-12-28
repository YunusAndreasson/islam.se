/**
 * THE NEXT PAGE ARRIVES WITH ITS PICTURES IN IT.
 *
 * <ClientRouter /> swaps the page in as soon as its HTML is there. Two things then made
 * the pictures flicker (seen frame by frame on production, 2026-12-28):
 *
 *   They were asked for only after the swap, so a page opened with empty frames and the
 *   photographs dropped in a tenth of a second later. `fetchPictures` asks for them while
 *   the swap is being prepared, and the swap may wait for them, but only briefly.
 *
 *   They are `decoding="async"`, which lets a frame be painted without a picture that is
 *   loaded but not yet decoded. On a first visit that is right: the text should not wait.
 *   In a swap it blinks, and a photograph travelling to its cover went pale halfway.
 *   `holdPictures` asks for the ones on screen to be painted together with their page.
 */

/** Kept until the next navigation: a picture nobody refers to may be dropped again. */
const coming = new Set<Node>();

/** How long a page may wait for its pictures. On a slow line they come later, as before. */
const PATIENCE = 120;

/** Starts on the pictures the next page marks as its first screen (`loading="eager"`), and
 *  settles when they can be painted or the patience is out. The whole <picture> is taken
 *  over, so the browser picks the same file as the page will. */
export async function fetchPictures(next: Document): Promise<void> {
	coming.clear();
	const ready = Array.from(
		next.querySelectorAll<HTMLImageElement>('main img[loading="eager"]'),
		(source) => {
			const copy = document.importNode(source.closest("picture") ?? source, true);
			coming.add(copy);
			return (copy instanceof HTMLImageElement ? copy : copy.querySelector("img"))?.decode();
		},
	);
	if (ready.length === 0) return;
	await Promise.race([
		Promise.allSettled(ready),
		new Promise((resolve) => setTimeout(resolve, PATIENCE)),
	]);
}

/** Before the new page is painted: its pictures on screen are painted with it. */
export function holdPictures(): void {
	for (const img of document.querySelectorAll<HTMLImageElement>("main img")) {
		const { top, bottom } = img.getBoundingClientRect();
		// What follows is further down still, and may lie in a part not yet laid out.
		if (top >= innerHeight) break;
		if (bottom > 0) img.decoding = "sync";
	}
}
