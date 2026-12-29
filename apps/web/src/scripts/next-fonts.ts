/**
 * The next page's fonts are at hand before the page is.
 *
 * A page names the faces its first screen is set in as preloads in its head. Asked for only
 * when the page was up, a face the reader had not met yet (the Arabic of a verse) was first
 * painted in a stand-in and the lines moved when it came. The faces are declared alike on
 * every page and the router keeps the declarations, so one loaded here is loaded there.
 *
 * The italic and the honorific sign are not in the head: no page's first line is set in
 * them. A page that uses them asked for them in its first layout, and set them in a stand-in
 * until they came. They are looked for in its text instead.
 */
const HONORIFIC = /[\uFDFA\uFDFB]/;

/** Whether the next page needs a face: named in its head, or used in its text. */
function needs(next: Document, face: CSSStyleDeclaration): boolean {
	const source = face.getPropertyValue("src");
	const named = next.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="font"]');
	if ([...named].some((link) => source.includes(link.getAttribute("href") ?? "\0"))) return true;
	const range = face.getPropertyValue("unicode-range");
	if (/FDFA/i.test(range)) return HONORIFIC.test(next.body.textContent ?? "");
	return (
		face.getPropertyValue("font-style") === "italic" &&
		/U\+0+-/i.test(range) &&
		next.querySelector("main :is(em, i, cite, dfn)") !== null
	);
}

/** A page this large (elements) is not laid out again for a face it does not use. A face that
 *  comes in makes the page the reader is on a new layout from top to bottom. On an ordinary
 *  page, under 2,000 elements, that is little, and the tap it is done for is up to 150 ms
 *  quicker with the faces in use. On /ai-barometern/, with 9,400, it was 200 ms at once
 *  (a phone, 2026-12-29). */
const LARGE = 3000;

/** Takes a face into use, or on a large page only has its file in the browser's cache. */
function load(face: CSSStyleDeclaration, keepOnly: boolean): void {
	if (keepOnly) {
		const file = /url\("?([^")]+)"?\)/.exec(face.getPropertyValue("src"))?.[1];
		// Read to the end, or it is not kept. In the cache already, it asks for nothing.
		if (file)
			void fetch(file, { cache: "force-cache", priority: "low" })
				.then((response) => response.arrayBuffer())
				.catch(() => undefined);
		return;
	}
	const weight = face.getPropertyValue("font-weight").split(" ")[0] ?? "400";
	const style = face.getPropertyValue("font-style") || "normal";
	const sample = /FDFA/i.test(face.getPropertyValue("unicode-range")) ? "\uFDFA" : "a";
	void document.fonts
		.load(`${style} ${weight} 1em ${face.getPropertyValue("font-family")}`, sample)
		.catch(() => undefined);
}

export function loadFontsAhead(next: Document): void {
	const keepOnly = document.getElementsByTagName("*").length > LARGE;
	for (const { cssRules } of document.styleSheets) {
		for (const rule of cssRules) {
			// A sheet that declares web fonts (Astro's <Font>) begins with them.
			if (!(rule instanceof CSSFontFaceRule)) break;
			if (needs(next, rule.style)) load(rule.style, keepOnly);
		}
	}
}
