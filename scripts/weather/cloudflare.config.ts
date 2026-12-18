import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./worker.mjs" with { type: "cf-worker" };

export default defineConfig({
	accountId: "268ba8e0685ad4a55f6e384ade67a941",
	worker: {
		name: "islam-se-weather",
		entrypoint,
		compatibilityDate: "2026-12-01",
		compatibilityFlags: ["nodejs_compat"],
		workersDev: false,
		triggers: [
			triggers.fetch({ pattern: "islam.se/api/weather/v2/*", zone: "islam.se" }),
			triggers.scheduled({ schedule: "6 * * * *" }),
		],
		env: {
			WEATHER: bindings.kv({ id: "51352293ccf94b41b8af36361405bebf" }),
		},
	},
});
