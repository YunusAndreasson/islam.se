// Run with node --test scripts/bench/finders.mjs after an Astro production build.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser, serveDist, WEB } from "./lib.mjs";

test("mobile directories work before and without a map", async (t) => {
	const server = await serveDist(process.env.FINDER_DIST ?? `${WEB}dist`);
	t.after(() => server.close());
	const browser = await launchBrowser();
	t.after(() => browser.close());
	const page = await browser.newPage({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		reducedMotion: "reduce",
	});
	page.setDefaultTimeout(8000);
	const requests = [];
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.route("**/*", (route) => {
		const url = new URL(route.request().url());
		requests.push(url.pathname);
		if (url.origin !== server.url || url.pathname === "/data/moskeer.json") return route.abort();
		return route.continue();
	});
	const visit = async (path) => {
		requests.length = 0;
		const response = await page.goto(server.url + path, { waitUntil: "networkidle" });
		assert.equal(response.status(), 200);
		assert.deepEqual(
			requests.filter((r) =>
				/maplibre-gl|map-detail-page|render-field|\/places\.|\/data\/(orter|moskeer)\.json/.test(r),
			),
			[],
		);
	};

	await visit("/bonetider/");
	await page.locator("#place-query").fill("malmo");
	await page.locator('#place-results a[href="/bonetider/malmo/"]').waitFor();
	await page.keyboard.press("Escape");
	assert.equal(await page.locator("#place-results").isVisible(), false);
	await page.locator(".city-tomorrow summary").click();
	assert.equal(await page.locator("[data-tomorrow-prayer]:visible").count(), 6);
	const detail = page.waitForResponse((response) => response.url().includes("map-detail-page"));
	await page.locator(".bf-map-toggle").click();
	await detail;
	await page.waitForFunction(() => document.querySelector(".bf-canvas").width !== 300);
	await visit("/bonetider/stockholm/#bt-stad-ta-med");
	assert.equal(await page.locator("#bt-stad-ta-med").evaluate((el) => el.open), true);
	assert.equal(await page.locator(".bf-summary .bf-next-time").isVisible(), true);

	await visit("/moskeer/?q=stockholm");
	const count = await page.locator("#mk-count").innerText();
	assert.match(count, /^[1-9]/);
	await page.locator('[data-mk-view="map"]').click();
	await page.locator("#moskeer-map.is-error").waitFor();
	await page.locator('[data-mk-view="list"]').click();
	assert.equal(await page.locator("#mk-count").innerText(), count);
	assert.equal(await page.locator("#mk-search").inputValue(), "stockholm");
	await page.locator("#mk-search").fill("zzzzzzzzz");
	await page.locator("#mk-empty").waitFor();
	await page.locator("#mk-clear").click();
	assert.equal(new URL(page.url()).search, "");
	await visit("/moskeer/stockholm/");
	await page.locator(".mk-show-map").first().click();
	await page.locator("#moskeer-map.is-error").waitFor();
	assert.ok(await page.locator(".mk-list-item").first().isVisible());
	await page.setViewportSize({ width: 1280, height: 900 });
	await visit("/moskeer/");
	assert.ok(requests.includes("/data/moskeer.svg"));
	await page.locator(".mk-overview").press("Enter");
	await page.locator("#moskeer-map.is-error").waitFor();
	assert.deepEqual(errors, []);
});
