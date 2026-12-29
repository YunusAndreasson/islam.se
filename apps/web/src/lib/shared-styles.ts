// Gives the stylesheet every page shares an element of its own, after the build.
//
// `inlineStylesheets: "always"` puts all of a page's CSS in one <style>: some 90 kB that
// every page has, and 5 to 40 kB that is its own. <ClientRouter /> keeps a <style> whose text
// is the same on the next page and replaces one whose text differs by a byte, so every tap
// threw the whole sheet away and read it in again. With it went the fallback faces declared
// in it (font-fallbacks.css), and a change of faces makes the browser shape every line of
// text anew: 220 ms of a tap on a phone for the 52 boxes of an answer's first screen
// (traced 2026-12-29).
//
// The parts are cut where the bundler joined two files and stay in their order, so the
// cascade is the one that was built. page-swap.ts keeps that order between pages.

const STYLE = /<style>([\s\S]*?)<\/style>/g;

/** Below this a piece is not worth an element and a line in the policy. */
const WORTH = 10_000;
/** The share of the site's different sheets that must hold a piece for it to be the site's. */
const COMMON = 0.9;

const openAt = (css: string): number => css.split("{").length - css.split("}").length;

/** The pieces of CSS (whole files, as the bundler joined them) that nearly every one of the
 *  given sheets holds. */
export function sharedPieces(sheets: ReadonlySet<string>): Set<string> {
	const count = new Map<string, number>();
	for (const sheet of sheets)
		for (const piece of new Set(sheet.split("\n")))
			if (piece.length >= WORTH) count.set(piece, (count.get(piece) ?? 0) + 1);
	return new Set(
		[...count]
			.filter(([css, n]) => n >= sheets.size * COMMON && openAt(css) === 0)
			.map(([css]) => css),
	);
}

/** The large inline sheets in one page. */
export function largeSheets(html: string): string[] {
	return [...html.matchAll(STYLE)].map((m) => m[1] ?? "").filter((css) => css.length >= WORTH);
}

/** The page with each shared piece in a <style> of its own, everything in the same order. */
export function splitSharedStyles(html: string, shared: ReadonlySet<string>): string {
	return html.replace(STYLE, (element, css: string) => {
		const parts: string[] = [];
		let own: string[] = [];
		const close = () => {
			if (own.length > 0) parts.push(own.join("\n"));
			own = [];
		};
		for (const piece of css.split("\n")) {
			if (!shared.has(piece)) {
				own.push(piece);
				continue;
			}
			close();
			parts.push(piece);
		}
		close();
		// A cut inside a rule would lose it, and only a file that is not whole could cause one.
		if (parts.length < 2 || parts.some((part) => openAt(part) !== 0)) return element;
		return parts.map((part) => `<style>${part}</style>`).join("");
	});
}
