import { describe, expect, it } from "vitest";
import { absoluteSiteLinks } from "./config";

describe("absoluteSiteLinks", () => {
	// One essay refers to another with »[Titel](/slug/)«. On the site that link works; in a
	// feed reader it has nothing to resolve against and leads nowhere.
	it("spells out a link to another page of the site", () => {
		expect(
			absoluteSiteLinks(
				'<p>Essän ”<a href="/ater-ni-var-for-sig/">Äter ni var för sig?</a>” har visat det.</p>',
				"https://islam.se",
			),
			"a site-relative link in feed content must carry the origin",
		).toBe(
			'<p>Essän ”<a href="https://islam.se/ater-ni-var-for-sig/">Äter ni var för sig?</a>” har visat det.</p>',
		);
	});

	it("spells out a picture's files, every size of them", () => {
		expect(
			absoluteSiteLinks(
				'<img alt="Karta" src="/_astro/a.webp" srcset="/_astro/a1.webp 480w, /_astro/a2.webp 720w">',
				"https://islam.se",
			),
		).toBe(
			'<img alt="Karta" src="https://islam.se/_astro/a.webp" srcset="https://islam.se/_astro/a1.webp 480w, https://islam.se/_astro/a2.webp 720w">',
		);
	});

	it("leaves outside links, protocol-relative links and note anchors as they are", () => {
		const html =
			'<a href="https://www.svt.se/kultur/x">SVT</a> <a href="//cdn.example/x">x</a> <a id="fnref-1" href="#fn-1">1</a>';
		expect(absoluteSiteLinks(html, "https://islam.se")).toBe(html);
	});
});
