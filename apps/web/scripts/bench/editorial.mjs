// Run against a production build with node --test scripts/bench/editorial.mjs.
// Set CAPTURES to save the same spread of pages before and after a design change.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { test } from "node:test";
import { launchBrowser, serveDist, WEB } from "./lib.mjs";

test("production editorial templates", async (t) => {
	const server = await serveDist(`${WEB}dist`);
	t.after(() => server.close());
	const browser = await launchBrowser();
	t.after(() => browser.close());
	const dir = process.env.CAPTURES;
	if (dir) await mkdir(dir, { recursive: true });
	const matrix = {
		"": [320, 390, 430, 768, 900, 901, 1024, 1280, 1440, 1920],
		"om-dessa-ord-nar-er": [320, 390, 1440],
		essaer: [390, 1024],
		svar: [320, 768],
		fordjupning: [390, 1440],
		"amnen/sjalen": [390],
		tradar: [768],
		bonetider: [320, 1024],
		"bonetider/stockholm": [320, 390],
		moskeer: [390, 1280],
		"det-islamiska-aret": [320, 768],
		"ai-barometern": [320, 1440],
		podcast: [320, 390],
		"ater-ni-var-for-sig": [390],
		"svar/vad-ar-tawhid": [390],
		om: [320],
	};
	for (const [path, widths] of Object.entries(matrix)) {
		for (const width of widths) {
			const name = `${path.replace("/", "-") || "home"}-${width}`;
			await t.test(name, async () => {
				const page = await browser.newPage({
					viewport: { width, height: width < 600 ? 844 : 900 },
					hasTouch: width < 600,
					colorScheme: [390, 1024, 1920].includes(width) ? "dark" : "light",
					reducedMotion: "reduce",
				});
				try {
					page.setDefaultTimeout(10000);
					// Fixtures never require remote maps, analytics or a live news feed.
					await page.route("**/*", (route) =>
						new URL(route.request().url()).origin === server.url ? route.continue() : route.abort(),
					);
					if (path === "om-dessa-ord-nar-er" && width === 390) {
						await page.addInitScript(() => localStorage.setItem("rp:om-dessa-ord-nar-er", "0.45"));
					}
					const response = await page.goto(new URL(path ? `/${path}/` : "/", server.url).href);
					assert.ok(response.ok(), `Page returned ${response.status()}`);
					await page.evaluate(() => document.fonts.ready);
					if (dir) await page.screenshot({ path: `${dir}/${name}.jpg`, quality: 86 });
					assert.ok(
						await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
						"Page scrolls sideways",
					);
					await checkPage(page, path, width, dir);
				} finally {
					await page.close();
				}
			});
		}
	}

	// On narrow screens the row of links disappears and left no working menu without JS.
	await t.test("navigation without scripts", async () => {
		const page = await browser.newPage({
			javaScriptEnabled: false,
			viewport: { width: 320, height: 844 },
		});
		await page.goto(server.url);
		await page.locator("a.search-trigger").click();
		assert.ok(
			await page.locator("#site-menu:target a").first().isVisible(),
			"Menu must lead to the navigation links",
		);
		assert.ok(await page.locator(".amnen [data-tab]").last().getAttribute("href"));
		await page.close();
	});
});

async function checkPage(page, path, width, dir) {
	if (!path) {
		// At 320px the mast wrapped without overflowing, taking a second row above the lead.
		const logo = await page.locator(".site-home").boundingBox();
		const menu = await page.locator(".search-trigger").boundingBox();
		assert.ok(
			Math.abs(logo.y + logo.height / 2 - (menu.y + menu.height / 2)) < 2,
			"Mast must stay on one row",
		);
		if (width === 390) await checkTabsAndSearch(page, dir);
		if (width === 1440) {
			const shelf = page.locator(".amnen");
			await shelf.scrollIntoViewIfNeeded();
			if (dir) await shelf.screenshot({ path: `${dir}/cards.jpg` });
			// Longer titles and decks used to push only their own date down.
			const dates = await shelf
				.locator(".archive-meta:visible")
				.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
			assert.ok(
				dates.length > 1 && Math.max(...dates) - Math.min(...dates) < 1,
				"Card dates must share a baseline",
			);
		}
	}
	if (path === "ai-barometern" && width === 320) {
		// The illustration squeezed the last two letters of barometern onto a third line.
		assert.ok(
			await page
				.locator("h1")
				.evaluate((h) => h.offsetHeight <= 2 * parseFloat(getComputedStyle(h).lineHeight) + 1),
		);
	}
	if (path === "bonetider/stockholm") {
		const table = page.locator(".bt-scroll");
		assert.equal(await table.locator('time[aria-current="date"]').count(), 1);
		assert.ok(
			await table.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
			"Last prayer must fit the table",
		);
	}
	if (path === "om-dessa-ord-nar-er" && width === 390) {
		await page.locator(".resume-go").click();
		assert.ok(
			await page.evaluate(() => scrollY > innerHeight),
			"Resume must return to the saved passage",
		);
	}
	if (path === "svar") {
		await page.locator("#svar-search").fill("zzzzzzzzzz");
		assert.equal(await page.locator(".svar-section:visible").count(), 0);
		await page.locator("#svar-search").clear();
		assert.ok(await page.locator(".section-nav").isVisible());
	}
	if (path === "essaer") {
		const essays = page.locator("#alla-essaer .archive-item");
		const all = await essays.count();
		await page.locator("#alla-essaer button[data-min]").last().click();
		const shown = await essays.filter({ visible: true }).count();
		assert.ok(shown > 0 && shown < all, "A length must narrow the index");
	}
	if (path === "podcast" && width === 320) {
		await page.locator(".audio-trigger").first().click();
		const seek = page.locator(".fp-progress[aria-valuetext]");
		await seek.waitFor();
		assert.ok(
			(await seek.boundingBox()).height >= 44,
			"Player seek track needs a finger-sized target",
		);
		await page.locator(".fp-speed").click();
		if (dir) await page.screenshot({ path: `${dir}/audio.jpg` });
		await page.locator(".fp-close").click();
	}
}

async function checkTabsAndSearch(page, dir) {
	const tabs = page.locator(".amnen [data-tab]");
	await tabs.first().focus();
	const y = await page.evaluate(() => scrollY);
	await page.keyboard.press("End");
	assert.equal(await tabs.last().getAttribute("aria-selected"), "true");
	assert.equal(await page.evaluate(() => scrollY), y, "Choosing a tab must only scroll its row");
	const box = await tabs.last().boundingBox();
	assert.ok(box.x >= 0 && box.x + box.width <= 390, "Selected tab must be fully visible");
	if (dir) await page.screenshot({ path: `${dir}/tabs.jpg` });
	await page.keyboard.press("Home");
	// Opening the phone menu used to download the whole search index even for navigation.
	let loads = 0;
	await page.route("**/search-index.json", (route) => {
		loads++;
		return route.continue();
	});
	await page.locator(".search-trigger").click();
	await page.locator(".palette-browse").waitFor();
	assert.equal(loads, 0, "The menu must work before the index is requested");
	await page.locator(".palette-input").fill("islam");
	await page.locator(".palette-opt").first().waitFor();
	assert.equal(loads, 1, "Search should share one index request");
	if (dir) await page.screenshot({ path: `${dir}/search.jpg` });
	await page.keyboard.press("ArrowDown");
	assert.equal(
		await page.locator(".palette-input").getAttribute("aria-activedescendant"),
		"palette-opt-1",
	);
	await page.keyboard.press("Escape");
	assert.equal(await page.locator("dialog[open]").count(), 0);
}
