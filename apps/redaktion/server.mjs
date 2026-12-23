// Serves the built desk. On the server it answers on 443 with its own certificate, and the
// firewall lets only the home address reach it; elsewhere it stays on localhost.
import { readFileSync } from "node:fs";
import { serve } from "srvx";
import { staticMiddleware } from "srvx/static";
import handler from "./dist/server/server.js";

const port = Number(process.env.PORT ?? 3200);
const hostname = process.env.HOST ?? "127.0.0.1";
const cert = process.env.TLS_CERT;
const key = process.env.TLS_KEY;

const health = (request, next) =>
	new URL(request.url).pathname === "/healthz" ? new Response("ok") : next();

/** The essay's text comes from a model, so the page may run our own scripts and no others. */
const headers = async (_request, next) => {
	const response = await next();
	const out = new Response(response.body, response);
	out.headers.set("x-content-type-options", "nosniff");
	out.headers.set("referrer-policy", "no-referrer");
	out.headers.set("x-frame-options", "DENY");
	if (cert) out.headers.set("strict-transport-security", "max-age=31536000");
	return out;
};

serve({
	port,
	hostname,
	silent: true,
	...(cert && key
		? {
				protocol: "https",
				tls: { cert: readFileSync(cert, "utf8"), key: readFileSync(key, "utf8") },
			}
		: {}),
	middleware: [
		headers,
		health,
		staticMiddleware({ dir: new URL("./dist/client", import.meta.url).pathname }),
	],
	fetch: handler.fetch,
});

console.log(`The desk listens on ${cert ? "https" : "http"}://${hostname}:${port}`);
