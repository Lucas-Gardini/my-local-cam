import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
	main: {
		plugins: [externalizeDepsPlugin()],
		resolve: {
			alias: {
				"@shared": resolve("src/shared"),
			},
		},
	},
	preload: {
		plugins: [externalizeDepsPlugin()],
		resolve: {
			alias: {
				"@shared": resolve("src/shared"),
			},
		},
		build: {
			// Sandboxed preload scripts must be CommonJS regardless of the
			// package's "type": "module" (Electron does not load ESM preloads
			// in a sandboxed BrowserWindow), so force cjs output here.
			rollupOptions: {
				output: {
					format: "cjs",
					entryFileNames: "[name].cjs",
				},
			},
		},
	},
	renderer: {
		root: "src/renderer",
		resolve: {
			alias: {
				"@renderer": resolve("src/renderer/src"),
				"@shared": resolve("src/shared"),
			},
		},
		plugins: [react()],
	},
});
