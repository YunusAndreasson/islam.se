// Which file answers which address. Cloudflare Pages did this by itself. Workers' own
// version differs in two ways that matter here: it moves a page with a temporary 307 where
// Pages sent 308, and a missing file under /_astro/ gets the year-long Cache-Control that
// public/_headers sets there, so a browser that asked during a publish would keep the 404.

import { byteRange } from "./ranges";

export interface AssetEnvironment {
	ASSETS: { fetch(request: Request): Promise<Response> };
}

/** The path as the file system spells it: decoded, and with repeated slashes joined, so
 *  that "//example.com/x" can never become the host of a redirect. */
function filePath(pathname: string): string {
	let path = pathname;
	try {
		path = decodeURIComponent(pathname);
	} catch {
		// A stray % is kept as it is, and matches no file.
	}
	return path.replace(/\/+/g, "/");
}

/** Answer a request from the built files, as Cloudflare Pages answers it.
 * @param sizes byte lengths of the files that answer byte ranges, by path */
export async function serve(
	request: Request,
	env: AssetEnvironment,
	sizes: Record<string, number>,
): Promise<Response> {
	const url = new URL(request.url);
	const path = filePath(url.pathname);

	const ask = (file: string, init: RequestInit) => {
		const address = new URL(url);
		address.pathname = file;
		return env.ASSETS.fetch(new Request(address, init));
	};
	/** The file, or null. The reader's own headers go with it, so a page they have is a 304. */
	const file = async (name: string): Promise<Response | null> => {
		const answer = await ask(name, { method: request.method, headers: request.headers });
		return answer.status === 404 ? null : answer;
	};
	const exists = async (name: string) => (await ask(name, { method: "HEAD" })).status === 200;

	/** An answer that is not a file. It carries what public/_headers says for the address,
	 *  and that comes with the asset server's own answer for it. */
	const answer = async (status: number, extra: Record<string, string>, body?: BodyInit | null) => {
		const { headers: source } = await ask(url.pathname, { method: "HEAD" });
		const headers = new Headers(source);
		for (const name of ["cache-control", "content-length", "content-type", "etag"]) {
			headers.delete(name);
		}
		for (const [name, value] of Object.entries(extra)) headers.set(name, value);
		return new Response(body ?? null, { status, headers });
	};
	const moved = (to: string) =>
		answer(308, { location: to.split("/").map(encodeURIComponent).join("/") + url.search });
	const missing = async () => {
		const page = await ask("/404.html", { method: request.method });
		return answer(
			404,
			{ "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
			page.body,
		);
	};

	if (request.method !== "GET" && request.method !== "HEAD") return answer(405, {});

	if (path.endsWith("/")) {
		const page = await file(`${path}index.html`);
		if (page) return page;
		const bare = path.slice(0, -1);
		if (bare.endsWith("/index")) return moved(bare.slice(0, -"index".length));
		return bare && (await exists(`${bare}.html`)) ? moved(bare) : missing();
	}

	const exact = await file(path);
	if (exact) {
		if (path.endsWith("/index.html")) return moved(path.slice(0, -"index.html".length));
		if (path.endsWith(".html")) return moved(path.slice(0, -".html".length));
		return byteRange(request, exact, sizes[path]);
	}
	if (path.endsWith("/index")) return moved(path.slice(0, -"index".length));
	const page = await file(`${path}.html`);
	if (page) return page;
	return (await exists(`${path}/index.html`)) ? moved(`${path}/`) : missing();
}
