import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { hasSession, lock } from "./server/session.ts";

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
	if (!door || pathname === "/login" || hasSession(request.headers.get("cookie"), door.secret))
		return next();
	const wantsPage =
		request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
	return wantsPage
		? new Response(null, { status: 302, headers: { location: "/login" } })
		: new Response("Log in first.", { status: 401 });
});

export const startInstance = createStart(() => ({
	requestMiddleware: [
		session,
		createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" }),
	],
}));
