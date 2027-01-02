import { resolve } from "node:path";
import { defineConfig } from "vite";

/** The program that updates the server and the VPS. The oldest system accepted there has Node.js 18. */
export default defineConfig({
	resolve: { alias: { "@shared": resolve("src/shared") } },
	ssr: { noExternal: true },
	build: {
		ssr: "src/upgrade/index.ts",
		target: "node18",
		outDir: "out-server",
		emptyOutDir: false,
		rollupOptions: { output: { entryFileNames: "upgrade.mjs", format: "es" } },
	},
});
