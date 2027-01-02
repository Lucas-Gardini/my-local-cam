import { afterEach, expect, it } from "vitest";
import { outsideAssets, pageAssets } from "../src/main/remote/assets";
import { en as remote } from "../src/main/remote/page/text.js";
import { ptzMoveSchema } from "../src/shared/schemas";
import { en } from "../src/shared/en";
import { setLanguage, systemLanguage, t } from "../src/shared/i18n";
import { formatElapsed } from "../src/renderer/src/lib/outage";

afterEach(() => setLanguage("pt"));
const places = (text: string) => [...text.matchAll(/\{\d\}/g)].map(String).sort();

it("mantém no inglês os mesmos valores e espaços das pontas", () => {
	for (const texts of [en, remote as Record<string, string>])
		for (const [pt, english] of Object.entries(texts)) {
			expect(places(english), pt).toEqual(places(pt));
			expect([english.startsWith(" "), english.endsWith(" ")], pt).toEqual([pt.startsWith(" "), pt.endsWith(" ")]);
			expect(english.trim(), pt).not.toBe("");
		}
});

it("traduz e encaixa os valores, sem interpretar o que veio do usuário", () => {
	expect(t("{0} de {1} no ar", 2, 5)).toBe("2 de 5 no ar");
	setLanguage("en");
	expect(t("{0} de {1} no ar", 2, 5)).toBe("2 of 5 online");
	expect(t("Câmera “{0}” removida.", "{0} $&")).toBe("Camera “{0} $&” removed.");
	expect(formatElapsed(3_900_000)).toBe("1 h and 5 min");
});

it("traduz as mensagens dos esquemas no momento do erro", () => {
	const message = () => ptzMoveSchema.safeParse({ x: 0, y: 0, zoom: 0 }).error?.issues[0]?.message;
	expect(message()).toBe("Movimento vazio.");
	setLanguage("en");
	expect(message()).toBe("Empty movement.");
});

it("usa português só em sistemas em português", () => {
	expect(["pt-BR", "pt-PT", "pt", "en-US", "es", ""].map(systemLanguage)).toEqual(["pt", "pt", "pt", "en", "en", "en"]);
});

it("tem em inglês todos os textos da página remota", () => {
	const page = ["/app.js", "/control.js", "/replay.js"].map((file) => String({ ...pageAssets, ...outsideAssets }[file]?.body)).join("\n");
	const used = [...page.matchAll(/\bt\(([^)]*?"[^"]+"[^)]*)/g)].flatMap(([, inside]) => [...inside.matchAll(/"([^"]+)"/g)].map(([, text]) => text)).filter((text) => text !== "layout");
	expect(used.length).toBeGreaterThan(25);
	for (const text of used) expect(remote, text).toHaveProperty([text]);
	expect(page.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "").match(/^(?!.*\bt\().*"[^"]*[À-ú][^"]*".*$/gm)).toBeNull();
});
