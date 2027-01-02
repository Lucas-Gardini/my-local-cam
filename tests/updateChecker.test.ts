import { describe, expect, it, vi } from "vitest";
import { UPDATE_REFUSED } from "../src/shared/settings.types";
import { isNewer } from "@shared/versions";
import { createUpdateChecker, fetchLatestVersion } from "../src/main/updates/updateChecker";

const HOUR = 3_600_000;

function setup(enabled = true) {
	const state = { enabled, now: 0, latest: "0.27.0" };
	const fetchLatest = vi.fn(async () => state.latest);
	const changed = vi.fn();
	const checker = createUpdateChecker({
		version: "0.26.0",
		enabled: () => state.enabled,
		fetchLatest,
		changed,
		now: () => state.now,
	});
	return { state, fetchLatest, changed, checker };
}

it("compara versões por número, não por texto", () => {
	expect(isNewer("0.10.0", "0.9.9")).toBe(true);
	expect(isNewer("1.0.0", "0.99.9")).toBe(true);
	expect(isNewer("0.26.0", "0.26.0")).toBe(false);
	expect(isNewer("0.25.9", "0.26.0")).toBe(false);
});

describe("consulta ao GitHub", () => {
	const answer = (status: number, location?: string) =>
		vi.fn(async (_url: string, _options: RequestInit) => new Response(null, { status, headers: location ? { location } : {} }));
	const page = "https://github.com/dono/app/releases";

	it("lê a versão do redirecionamento, sem usar a API, que tem limite por IP", async () => {
		const request = answer(302, `${page}/tag/v0.27.0`);
		expect(await fetchLatestVersion("dono/app", request)).toBe("0.27.0");
		const [url, options] = request.mock.calls[0];
		expect(url).toBe(`${page}/latest`);
		expect(options.redirect).toBe("manual");
	});

	it("recusa qualquer outro destino", async () => {
		for (const bad of [
			page,
			`${page}/tag/nightly`,
			`${page}/tag/v1.0.0/../x`,
			"https://exemplo.invalid/dono/app/releases/tag/v1.0.0",
			undefined,
		])
			await expect(fetchLatestVersion("dono/app", answer(302, bad))).rejects.toThrow();
	});

	it("separa a recusa do GitHub da falta de internet", async () => {
		for (const status of [403, 429, 503])
			await expect(fetchLatestVersion("dono/app", answer(status))).rejects.toThrow(UPDATE_REFUSED);
		const offline = async () => {
			throw new TypeError("fetch failed");
		};
		await expect(fetchLatestVersion("dono/app", offline)).rejects.toThrow("fetch failed");
	});
});

describe("verificação automática", () => {
	it("não acessa a internet enquanto estiver desligada ou sem resposta", async () => {
		const { state, fetchLatest, checker } = setup(false);
		await checker.tick();
		expect(fetchLatest).not.toHaveBeenCalled();
		state.enabled = true;
		await checker.tick();
		expect(fetchLatest).toHaveBeenCalledOnce();
		expect(checker.latest()).toBe("0.27.0");
	});

	it("consulta uma vez por dia", async () => {
		const { state, fetchLatest, checker } = setup();
		await checker.tick();
		state.now = 23 * HOUR;
		await checker.tick();
		expect(fetchLatest).toHaveBeenCalledTimes(1);
		state.now = 24 * HOUR;
		await checker.tick();
		expect(fetchLatest).toHaveBeenCalledTimes(2);
	});

	it("sem internet, falha em silêncio e tenta de novo em uma hora", async () => {
		const { state, fetchLatest, changed, checker } = setup();
		fetchLatest.mockRejectedValueOnce(new Error("offline"));
		await checker.tick();
		expect(changed).not.toHaveBeenCalled();
		state.now = HOUR - 1;
		await checker.tick();
		expect(fetchLatest).toHaveBeenCalledTimes(1);
		state.now = HOUR;
		await checker.tick();
		expect(checker.latest()).toBe("0.27.0");
	});
});

it("o botão consulta mesmo com a verificação desligada e mostra a falha", async () => {
	const { fetchLatest, checker } = setup(false);
	expect(await checker.check()).toBe("0.27.0");
	fetchLatest.mockRejectedValueOnce(new Error("offline"));
	await expect(checker.check()).rejects.toThrow();
});

it("não anuncia a versão que já está instalada", async () => {
	const { state, changed, checker } = setup();
	state.latest = "0.26.0";
	expect(await checker.check()).toBeNull();
	expect(changed).not.toHaveBeenCalled();
});

it("cliques repetidos dividem a mesma consulta", async () => {
	const { fetchLatest, checker } = setup();
	await Promise.all([checker.check(), checker.check(), checker.tick()]);
	expect(fetchLatest).toHaveBeenCalledOnce();
});
