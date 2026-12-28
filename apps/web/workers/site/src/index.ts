// The code in front of islam.se's static files. Cloudflare sends a file directly when the
// address is its exact name (cloudflare.config.ts lists the exceptions); what gets here is
// pages, redirects, 404s, Markdown for AI agents, sound and PDFs, the news page and the two
// correction forms.

import * as moskeRattelse from "./api/moske-rattelse.js";
import * as rattelse from "./api/rattelse.js";
import type { CorrectionEnvironment } from "./api/types";
import * as markdown from "./markdown.js";
import * as nyheter from "./nyheter/index.js";
import { type AssetEnvironment, serve } from "./pages";

/** Byte lengths of every mp3 and PDF in the build, compiled in by wrangler.config.ts. */
declare const MEDIA_SIZES: Record<string, number>;

type Environment = AssetEnvironment & CorrectionEnvironment & { NYHETER_FEED?: string };

// Build output that is never a page: no Markdown twin and nothing to negotiate.
const FILES_ONLY = /^\/(?:_astro|og|audio)\//;

function route(request: Request, env: Environment): Promise<Response> {
	const next = () => serve(request, env, MEDIA_SIZES);
	switch (new URL(request.url).pathname.toLowerCase().replace(/\/$/, "")) {
		case "/api/rattelse":
			return request.method === "POST"
				? rattelse.onRequestPost({ request, env })
				: rattelse.onRequest();
		case "/api/moske-rattelse":
			return request.method === "POST"
				? moskeRattelse.onRequestPost({ request, env })
				: moskeRattelse.onRequest();
		case "/nyheter":
			return nyheter.onRequest({ request, env, next });
		default:
			return next();
	}
}

export default {
	async fetch(request: Request, env: Environment): Promise<Response> {
		const { hostname, pathname } = new URL(request.url);
		const response = FILES_ONLY.test(pathname)
			? await serve(request, env, MEDIA_SIZES)
			: await markdown.onRequest({ request, env, next: () => route(request, env) });
		if (!hostname.endsWith(".workers.dev")) return response;
		// A copy of the site on another host. public/_headers says the same for the files
		// that never pass through here.
		const copy = new Response(response.body, response);
		copy.headers.set("x-robots-tag", "noindex");
		return copy;
	},
};
