import { describe, expect, it } from "vitest";
import { serve } from "./pages";

const FILES: Record<string, string> = {
	"/index.html": "start",
	"/404.html": "not found",
	"/svar/index.html": "answers",
	"/kod.html": "code",
	"/svar/index.md": "# answers",
	"/kalender.pdf": "0123456789",
};

/** The asset server as cloudflare.config.ts sets it up: an exact name or an empty 404, and
 *  what public/_headers says on both. */
const env = {
	ASSETS: {
		async fetch(request: Request) {
			const name = decodeURIComponent(new URL(request.url).pathname);
			const headers = new Headers({ "x-frame-options": "SAMEORIGIN" });
			if (name.startsWith("/_astro/")) headers.set("cache-control", "max-age=31536000, immutable");
			const body = FILES[name];
			if (body === undefined) return new Response(null, { status: 404, headers });
			const etag = `"${name}"`;
			headers.set("etag", etag);
			if (request.headers.get("if-none-match") === etag) {
				return new Response(null, { status: 304, headers });
			}
			headers.set("content-type", name.endsWith(".html") ? "text/html" : "text/plain");
			if (!headers.has("cache-control")) headers.set("cache-control", "max-age=0");
			return new Response(request.method === "HEAD" ? null : body, { headers });
		},
	},
};

const ask = (path: string, init?: RequestInit) =>
	serve(new Request(`https://islam.se${path}`, init), env, { "/kalender.pdf": 10 });

describe("addresses", () => {
	it.each([
		["/", "start"],
		["/svar/", "answers"],
		["//svar/", "answers"],
		["/kod", "code"],
		["/404", "not found"],
		["/svar/index.md", "# answers"],
	])("%s is a file", async (path, body) => {
		const response = await ask(path);
		expect(response.status).toBe(200);
		expect(await response.text()).toBe(body);
	});

	// 308, not the 307 of Workers' own html handling: these moves are for good.
	it.each([
		["/svar", "/svar/"],
		["/svar?a=1&b=2", "/svar/?a=1&b=2"],
		["/svar/index", "/svar/"],
		["/svar/index/", "/svar/"],
		["/svar/index.html", "/svar/"],
		["/index.html", "/"],
		["/index", "/"],
		["/kod/", "/kod"],
		["/kod.html", "/kod"],
		["/404.html", "/404"],
		["//svar", "/svar/"],
	])("%s moves to %s", async (path, to) => {
		const response = await ask(path);
		expect(response.status).toBe(308);
		expect(response.headers.get("location")).toBe(to);
		expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
		expect(response.headers.has("etag")).toBe(false);
		expect(response.headers.has("cache-control")).toBe(false);
		expect(await response.text()).toBe("");
	});

	it.each(["/nope", "/nope/", "/nope.pdf", "/svar.html", "/kalender.pdf/", "//evil.example/svar"])(
		"%s is the 404 page",
		async (path) => {
			const response = await ask(path);
			expect(response.status).toBe(404);
			expect(await response.text()).toBe("not found");
			expect(response.headers.get("cache-control")).toBe("no-store");
			expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
		},
	);

	// A browser that asks for a new script while a publish is on its way out must not keep
	// the 404 for a year, which is what public/_headers says for the folder.
	it("never lets a missing build file be kept", async () => {
		const response = await ask("/_astro/new.js");
		expect(response.status).toBe(404);
		expect(response.headers.get("cache-control")).toBe("no-store");
	});

	it("answers HEAD without a body", async () => {
		for (const [path, status] of [
			["/svar/", 200],
			["/svar", 308],
			["/nope", 404],
		] as const) {
			const response = await ask(path, { method: "HEAD" });
			expect(response.status).toBe(status);
			expect(await response.text()).toBe("");
		}
	});

	it("tells a reader who has the page that it is the same", async () => {
		const response = await ask("/svar/", { headers: { "if-none-match": '"/svar/index.html"' } });
		expect(response.status).toBe(304);
	});

	it("refuses to write", async () => {
		for (const path of ["/", "/svar", "/nope"]) {
			expect((await ask(path, { method: "POST", body: "x" })).status).toBe(405);
		}
	});
});
