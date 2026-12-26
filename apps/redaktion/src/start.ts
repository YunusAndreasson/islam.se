import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { ask, NO_SESSION } from "./desk/trouble.ts";
import { hasSession, lock, pageAsked } from "./server/session.ts";

/** Everything but the login page needs a session: pages, server functions, pictures, status. */
const session = createMiddleware({ type: "request" }).server(({ request, pathname, next }) => {
	let door: ReturnType<typeof lock>;
	try {
		door = lock();
	} catch {
		return new Response(
			"The desk has no password yet, so it stays closed. Run scripts/redaktion/set-password.sh on the server.\n",
			{ status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
		);
	}
	if (!door) return next();
	const known = hasSession(request.headers.get("cookie"), door.secret);
	// Cloudflare's login runs out on its own. Whoever comes back through it with the desk's
	// session still good is not asked for the password as well.
	if (pathname === "/login" && known && request.method === "GET") {
		const to = pageAsked(new URL(request.url).searchParams.get("to"));
		return new Response(null, { status: 302, headers: { location: to } });
	}
	if (known || pathname === "/login") return next();
	const wantsPage =
		request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
	const { pathname: path, search } = new URL(request.url);
	const to = path === "/" ? "" : `?to=${encodeURIComponent(path + search)}`;
	return wantsPage
		? new Response(null, { status: 302, headers: { location: `/login${to}` } })
		: new Response(NO_SESSION, { status: 401 });
});

export const startInstance = createStart(() => ({
	serverFns: { fetch: ask },
	requestMiddleware: [
		session,
		createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" }),
	],
}));
