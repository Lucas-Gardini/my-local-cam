import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

/** One file with everything inside: the package takes no `node_modules`. */
export default defineConfig({
	define: { __VERSION__: JSON.stringify(version) },
	resolve: { alias: { "@shared": resolve("src/shared") } },
	ssr: { noExternal: true, external: ["bufferutil", "utf-8-validate"] },
	build: {
		ssr: "src/server/index.ts",
		target: "node24",
		outDir: "out-server",
		emptyOutDir: true,
		rollupOptions: { output: { entryFileNames: "servidor.mjs", format: "es" } },
	},
});
