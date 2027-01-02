import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { pageAssets } from "../src/main/remote/assets";

// Images are only embedded in the built app, so their content is read from the source files.
const png = (path: string) => {
	expect(pageAssets[path]?.type).toBe("image/png");
	const body = readFileSync(`src/main/remote/page${path}`);
	expect(body.toString("latin1", 1, 4)).toBe("PNG");
	return [body.readUInt32BE(16), body.readUInt32BE(20)];
};

it("pode ser instalada na tela de início", () => {
	const page = String(pageAssets["/"].body);
	expect(page).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
	expect(page).toContain('<link rel="apple-touch-icon" href="/icon-180.png" />');
	const manifest = JSON.parse(String(pageAssets["/manifest.webmanifest"].body));
	expect(manifest).toMatchObject({ name: "MyLocalCam", display: "standalone", start_url: "/", scope: "/" });
	for (const icon of manifest.icons) expect(png(icon.src).join("x")).toBe(icon.sizes);
	expect(png("/icon-180.png")).toEqual([180, 180]);
});

it("só usa arquivos que o próprio servidor entrega", () => {
	const page = String(pageAssets["/"].body);
	for (const [, path] of page.matchAll(/(?:href|src)="([^"]+)"/g)) expect(pageAssets, path).toHaveProperty([path]);
});

it("o código da página só importa o que o servidor entrega", () => {
	const importsOf = (file: string) => [...String(pageAssets[file].body).matchAll(/from "([^"]+)"/g)].map(([, path]) => path);
	expect(importsOf("/app.js")).toEqual(["/video-rtc.js", "/control.js", "/direct.js", "/dom.js", "/install.js", "/replay.js", "/text.js", "/view.js"]);
	for (const file of Object.keys(pageAssets).filter((name) => name.endsWith(".js")))
		for (const path of importsOf(file)) expect(pageAssets, `${file} → ${path}`).toHaveProperty([path]);
});

it("asks for every script at once, and not one after the other", () => {
	const page = String(pageAssets["/"].body);
	for (const file of Object.keys(pageAssets).filter((name) => name.endsWith(".js") && name !== "/app.js"))
		expect(page, file).toContain(`<link rel="modulepreload" href="${file}" />`);
});
