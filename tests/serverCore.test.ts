import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/** Every file reached from the entry of the server, with the packages they ask for. */
function reach(entry: string) {
	const files = new Set<string>();
	const packages = new Map<string, string>();
	const visit = (file: string) => {
		if (files.has(file)) return;
		files.add(file);
		// Imports of types leave nothing in the program.
		const code = readFileSync(file, "utf8").replace(/^(import|export) type .*$/gm, "");
		for (const [, name] of code.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
			if (/\?(raw|inline)$|\.json$/.test(name)) continue;
			if (!/^[.@]\.?\/|^@shared/.test(name)) {
				packages.set(name, file);
				continue;
			}
			const base = name.startsWith("@shared") ? name.replace("@shared", "src/shared") : path.join(path.dirname(file), name);
			const found = [`${base}.ts`, `${base}/index.ts`, base].find((candidate) => existsSync(candidate));
			if (!found) throw new Error(`${name} em ${file}`);
			visit(path.normalize(found));
		}
	};
	visit(path.normalize(entry));
	return { files, packages };
}

it.each([
	["server", 20],
	["upgrade", 5],
])("the program %s never reaches Electron", (entry, least) => {
	const { files, packages } = reach(`src/${entry}/index.ts`);
	expect(files.size).toBeGreaterThan(least);
	expect(packages.get("electron")).toBeUndefined();
	expect(packages.get("electron-store")).toBeUndefined();
});
