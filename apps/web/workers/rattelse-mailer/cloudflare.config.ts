import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "islam-se-rattelse-mailer",
		entrypoint: "src/index.js",
		compatibilityDate: "2026-07-01",

		// Reachable only through the site's service binding (../site) — no workers.dev host, no route.
		workersDev: false,

		env: {
			// Pinned destination: this Worker is incapable of mailing anyone else, so a
			// compromised form endpoint cannot be turned into a relay.
			EMAIL: bindings.sendEmail({ destinationAddress: "yunus@edenmind.com" }),

			NOTIFY_FROM: bindings.text("rattelse@islam.se"),
			// Must be stated explicitly — send() dereferences `to` and a null does not
			// fall back to destinationAddress. The pin above is still what constrains
			// where this Worker is allowed to send.
			NOTIFY_TO: bindings.text("yunus@edenmind.com"),
		},

		observability: { enabled: true },
	},
});
