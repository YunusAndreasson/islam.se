import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { defineWranglerConfig } from "wrangler/experimental-config";

const DIST = join(import.meta.dirname, "../../dist");

// The Worker cannot see how long a static file is before it has read all of it, and a
// byte range has to name the full length. The lengths are measured here, from the same
// files that are uploaded, and compiled into src/index.ts.
const mediaSizes = Object.fromEntries(
	(existsSync(DIST) ? readdirSync(DIST, { recursive: true, encoding: "utf8" }) : [])
		.filter((file) => /\.(?:mp3|pdf)$/.test(file))
		.sort()
		.map((file) => [`/${file}`, statSync(join(DIST, file)).size]),
);

export default defineWranglerConfig({
	assetsDirectory: DIST,
	define: { MEDIA_SIZES: JSON.stringify(mediaSizes) },
	types: { generate: false },
	sendMetrics: false,
});
