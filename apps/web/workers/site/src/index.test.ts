import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "./index";

beforeEach(() => vi.stubGlobal("MEDIA_SIZES", {}));
afterEach(() => vi.unstubAllGlobals());

const env = {
	ASSETS: {
		fetch: vi.fn(async (request: Request) => {
			const { pathname } = new URL(request.url);
			const html = pathname === "/svar/index.html" || pathname === "/404.html";
			return html
				? new Response("<h1>x</h1>", { headers: { "content-type": "text/html" } })
				: new Response(null, { status: 404 });
		}),
	},
	RATTELSER: { prepare: vi.fn() },
	MAILER: { fetch: vi.fn() },
};

const ask = (address: string, init?: RequestInit) =>
	worker.fetch(new Request(new URL(address, "https://islam.se"), init), env);

describe("the Worker", () => {
	it("marks a page as negotiable, and a missing build file not", async () => {
		expect((await ask("/svar/")).headers.get("vary")).toBe("Accept");
		expect((await ask("/_astro/x.js")).headers.has("vary")).toBe(false);
	});

	it.each(["/api/rattelse", "/api/rattelse/", "/API/Rattelse", "/api/moske-rattelse"])(
		"%s takes POST only",
		async (path) => {
			const refused = await ask(path);
			expect(refused.status).toBe(405);
			expect(refused.headers.get("allow")).toBe("POST");
			// Reached, and stopped at the missing secret before anything is read or stored.
			vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
			const posted = await ask(path, { method: "POST", body: "{}" });
			expect(await posted.json()).toEqual({ ok: false, error: "server_misconfigured" });
		},
	);

	it("has no other API", async () => {
		expect((await ask("/api/annat")).status).toBe(404);
	});

	it("keeps every answer on workers.dev out of search engines", async () => {
		const host = "https://islam-se-site.example.workers.dev";
		for (const path of ["/svar/", "/svar", "/nope", "/api/rattelse", "/_astro/x.js"]) {
			expect((await ask(host + path)).headers.get("x-robots-tag")).toBe("noindex");
			expect((await ask(path)).headers.has("x-robots-tag")).toBe(false);
		}
	});
});
