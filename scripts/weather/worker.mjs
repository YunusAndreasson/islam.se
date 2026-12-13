import { createHash } from "node:crypto";
import { build } from "./smhi.mjs";

async function publish(kv, key, value) {
	const etag = createHash("sha256").update(value).digest("hex").slice(0, 32);
	await kv.put(key, value, { metadata: { etag } });
}

export default {
	async scheduled(_event, env) {
		// A run change during collection invalidates the entire batch. Retry once.
		const { grid, id, forecast } = await build().catch(async (error) => {
			console.warn("Retrying SMHI", error.message);
			return build();
		});
		const key = "grid-" + id;
		if (!(await env.WEATHER.get(key))) await publish(env.WEATHER, key, grid);
		await publish(env.WEATHER, "sweden", forecast);
		console.log("Updated SMHI forecast", id);
	},

	async fetch(request, env) {
		const url = new URL(request.url);
		if (request.method !== "GET" && request.method !== "HEAD")
			return new Response(null, { status: 405 });
		if (url.search) return new Response(null, { status: 400 });
		const file = /^\/api\/weather\/v1\/(sweden|grid-[a-f0-9]{20})$/.exec(url.pathname)?.[1];
		if (!file) return new Response(null, { status: 404 });
		const { value, metadata } = await env.WEATHER.getWithMetadata(file, { type: "stream" });
		if (!value) return new Response(null, { status: 404 });
		const etag = 'W/"' + metadata.etag + '"';
		const headers = {
			"Content-Type": "application/json",
			"Cache-Control":
				file === "sweden" ? "public, max-age=300" : "public, max-age=31536000, immutable",
			ETag: etag,
		};
		if (request.headers.get("If-None-Match") === etag)
			return new Response(null, { status: 304, headers });
		return new Response(request.method === "HEAD" ? null : value, { headers });
	},
};
