import { defineConfig } from "vitest/config";

// Plain Node: the app's Vite config loads the TanStack Start plugin, which the unit
// tests of the queue, the rules and the comment anchors neither need nor want.
export default defineConfig({
	test: {
		name: "redaktion",
		include: ["src/**/*.test.ts"],
		environment: "node",
		testTimeout: 30000,
	},
});
