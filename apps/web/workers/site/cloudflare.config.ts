import { bindings, defineConfig, triggers } from "cf/config";

// The Worker that serves islam.se. It sits in a package of its own because `cf` runs
// `astro build` in any folder whose package.json names Astro; here it bundles src/index.ts
// and takes the finished site from apps/web/dist (wrangler.config.ts).
//
// scripts/ship.mjs publishes it and accepts two shapes:
//   beside   no route, workersDev: true, previewUrls: false. On workers.dev, never indexed.
//   live     triggers: [triggers.fetch({ pattern: "islam.se/*", zone: "islam.se" })],
//            workersDev: false, previewUrls: false.
// In the live shape the Worker answers for islam.se, whatever the DNS record points at, as
// long as the zone has a proxied one.
export default defineConfig({
	worker: {
		name: "islam-se-site",
		entrypoint: "src/index.ts",
		compatibilityDate: "2026-02-15",

		// Moved here from Cloudflare Pages on 2026-12-28. A route and no `domains`: see ROUTE in
		// scripts/ship.mjs.
		triggers: [triggers.fetch({ pattern: "islam.se/*", zone: "islam.se" })],
		workersDev: false,
		previewUrls: false,

		assets: {
			// A file whose address is its exact name is sent without starting the Worker.
			// Everything else reaches src/pages.ts, which gives the answers Pages gave: 308
			// between the address with and without a slash, and a 404 no browser keeps.
			htmlHandling: "none",
			notFoundHandling: "none",
			// Files that need code: a redirect, a canonical link or byte ranges.
			runWorkerFirst: ["/*.html", "/*.md", "/*.mp3", "/*.pdf"],
		},

		env: {
			ASSETS: bindings.assets(),

			// Reader-submitted corrections (src/api). Read them with `pnpm rattelser`.
			// Migrations: ../../migrations.
			RATTELSER: bindings.d1({
				name: "islam-se-rattelser",
				id: "e1c0c473-1167-4986-ac36-4136d4b86493",
			}),

			// Sends the notification mail (workers/rattelse-mailer).
			MAILER: bindings.worker({ worker: "islam-se-rattelse-mailer" }),

			// Set with `cf workers secrets update`. A publish stops while either is missing.
			// The local server reads them from .dev.vars, see .dev.vars.example.
			IP_SALT: bindings.secret(),
			TURNSTILE_SECRET: bindings.secret(),
		},
	},
});
