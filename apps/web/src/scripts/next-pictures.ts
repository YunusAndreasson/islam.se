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

interface Coming {
	/** Referred to, because a picture nobody refers to may be dropped again. */
	pictures: Node[];
	settled: Promise<unknown>;
}

/** Those of the pages in hand, for as long as the page is. */
const coming = new WeakMap<Document, Coming>();
/** Those of the page being opened, kept until the next one is: its document is taken apart. */
let opening: Coming | undefined;

/** How long a page may wait for its pictures. On a slow line they come later, as before. */
const PATIENCE = 120;

/** Starts on the pictures the next page marks as its first screen (`loading="eager"`), and
 *  settles when they can be painted or the patience is out. The whole <picture> is taken
 *  over, so the browser picks the same file as the page will.
 *
 *  Asked twice for one document it answers with the same wait: when the page is in hand
 *  before the press, its pictures are asked for then, and the patience runs from there. */
export async function fetchPictures(next: Document): Promise<void> {
	opening = picturesOf(next);
	await opening.settled;
}

/** The same, for a page the reader may open: after everything else on the line. */
export function fetchPicturesAhead(next: Document): void {
	picturesOf(next, "low");
}

function picturesOf(next: Document, priority: "auto" | "low" = "auto"): Coming {
	const asked = coming.get(next);
	if (asked) return asked;
	const pictures: Node[] = [];
	const ready = Array.from(
		next.querySelectorAll<HTMLImageElement>('main img[loading="eager"]'),
		(source) => {
			const copy = document.importNode(source.closest("picture") ?? source, true);
			pictures.push(copy);
			const img = copy instanceof HTMLImageElement ? copy : copy.querySelector("img");
			if (img && priority === "low") img.fetchPriority = priority;
			return img?.decode();
		},
	);
	const settled =
		ready.length === 0
			? Promise.resolve()
			: Promise.race([
					Promise.allSettled(ready),
					new Promise((resolve) => setTimeout(resolve, PATIENCE)),
				]);
	const found = { pictures, settled };
	coming.set(next, found);
	return found;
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
