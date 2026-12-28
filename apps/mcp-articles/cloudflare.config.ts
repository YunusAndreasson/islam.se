import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "mcp-articles",
		entrypoint: "src/index.ts",
		compatibilityDate: "2025-04-01",
		compatibilityFlags: ["nodejs_compat"],
		workersDev: true,
		domains: ["mcp.islam.se"],
	},
});
