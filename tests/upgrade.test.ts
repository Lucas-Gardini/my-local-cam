import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DownloadFailure, downloadRelease } from "../src/main/updates/download";
import { ORIGIN, REPOSITORY } from "../src/main/updates/origin";
import { verifyProvenance } from "../src/main/updates/provenance";
import { type Machine, recover, upgrade } from "../src/upgrade/run";
import attestation from "./fixtures/release.sigstore.json";

let folder: string;
beforeEach(async () => {
	folder = await mkdtemp(path.join(tmpdir(), "mylocalcam-upgrade-"));
});
afterEach(() => rm(folder, { recursive: true }));

describe("the package published in the release 0.52.0, with its real proof", () => {
	const name = "MyLocalCam-Bridge-0.52.0-all.deb";
	const files = "https://release-assets.githubusercontent.com/x";
	async function bring(change: (content: Buffer) => Uint8Array = (content) => content, version = "0.52.0", origin = ORIGIN) {
		const content = change(await readFile(path.join("tests/fixtures", name)));
		return downloadRelease({
			repository: REPOSITORY,
			version,
			name: name.replace("0.52.0", version),
			folder: path.join(folder, "work"),
			signal: new AbortController().signal,
			verify: (proof, file) => verifyProvenance(proof, file, origin),
			async request(url) {
				const response = new Response(url.endsWith(".json") ? JSON.stringify(attestation) : (content as BodyInit));
				Object.defineProperty(response, "url", { value: files });
				return response;
			},
		});
	}
	const reason = (work: Promise<unknown>) => work.then(() => null, (error: DownloadFailure) => error.reason);

	it("is accepted", async () => {
		expect(await readdir(path.dirname((await bring()).file))).toEqual([name]);
	});
	it("is refused when it was changed, leaving nothing behind", async () => {
		expect(await reason(bring((content) => Buffer.concat([content, Buffer.from("x")])))).toBe("origin");
		expect(await readdir(folder)).toEqual([]);
	});
	it("is refused when an old file poses as a newer version", async () => {
		expect(await reason(bring(undefined, "0.99.0"))).toBe("origin");
	});
	it("is refused when it comes from elsewhere", async () => {
		expect(await reason(bring(undefined, "0.52.0", { ...ORIGIN, repositoryId: 1 }))).toBe("origin");
	});
});

type Recorded = Parameters<Machine["record"]>[0];
function machine(overrides: Partial<Machine> = {}) {
	const steps: string[] = [];
	const records: Recorded[] = [];
	const state = { version: "0.53.0", whole: true, held: false };
	const value: Machine = {
		installed: () => ({ ...state }),
		async download(version) {
			steps.push(`download ${version}`);
			return `/work/${version}.deb`;
		},
		async install(file, repair) {
			steps.push(`${repair ? "repair" : "install"} ${file}`);
			state.version = file.slice(6, -4);
			state.whole = true;
			return true;
		},
		healthy: async () => true,
		record: (progress) => void records.push(progress),
		clean: () => void steps.push("clean"),
		pause: async () => void steps.push("pause"),
		...overrides,
	};
	return { value, steps, records, state };
}
const previous = "0.53.0";

describe("upgrade", () => {
	it("downloads, installs and tells each step, with what is needed to go back", async () => {
		const { value, steps, records } = machine();
		expect(await upgrade("0.54.0", value)).toEqual({ state: "done", version: "0.54.0" });
		expect(steps).toEqual(["download 0.54.0", "install /work/0.54.0.deb", "clean"]);
		expect(records).toEqual([
			{ state: "downloading", version: "0.54.0" },
			{ state: "installing", version: "0.54.0", previous },
			{ state: "done", version: "0.54.0" },
		]);
	});
	it.each(["0.53.0", "0.52.0"])("refuses %s, which is not newer", async (asked) => {
		const { value, steps } = machine();
		expect(await upgrade(asked, value)).toEqual({ state: "failed", reason: "refused", version: asked });
		expect(steps).toEqual([]);
	});
	it("refuses anything that is not a version, without repeating it", async () => {
		for (const asked of ["", "latest", "0.54.0; id", "0.54.0\n", "../0.54.0", "0.54", "9999999.0.0"]) {
			const { value, steps, records } = machine();
			expect(await upgrade(asked, value)).toEqual({ state: "failed", reason: "refused", version: "0.53.0" });
			expect(steps).toEqual([]);
			expect(records).toHaveLength(1);
		}
	});
	it("respects a package that the administrator held", async () => {
		const { value, steps, state } = machine();
		state.held = true;
		expect(await upgrade("0.54.0", value)).toEqual({ state: "failed", reason: "held", version: "0.54.0" });
		expect(steps).toEqual([]);
	});
	it("installs nothing when the download is refused", async () => {
		for (const [error, reason] of [
			[new DownloadFailure("origin"), "origin"],
			[new DownloadFailure("offline"), "offline"],
			[Object.assign(new Error("full"), { code: "ENOSPC" }), "space"],
		] as const) {
			const { value, steps } = machine({
				download: async () => {
					throw error;
				},
			});
			expect(await upgrade("0.54.0", value)).toEqual({ state: "failed", version: "0.54.0", reason });
			expect(steps).toEqual(["clean"]);
		}
	});
	it("says that the old version goes on when the installation is refused", async () => {
		const { value, steps } = machine({ install: async () => false });
		expect(await upgrade("0.54.0", value)).toMatchObject({ state: "failed", reason: "install" });
		expect(steps).toEqual(["download 0.54.0", "clean"]);
	});
	it("goes back to the previous version when the new one does not answer", async () => {
		const { value, steps, state, records } = machine({ healthy: async (version) => version === previous });
		expect(await upgrade("0.54.0", value)).toMatchObject({ state: "failed", version: "0.54.0", reason: "reverted" });
		expect(steps).toEqual(["download 0.54.0", "install /work/0.54.0.deb", "download 0.53.0", "repair /work/0.53.0.deb", "clean"]);
		expect(records[2]).toEqual({ state: "installing", version: "0.54.0", previous, reverting: true });
		expect(state.version).toBe(previous);
	});
	it("says so when not even the previous version answers", async () => {
		const { value } = machine({ healthy: async () => false });
		expect(await upgrade("0.54.0", value)).toMatchObject({ state: "failed", reason: "broken" });
	});
	it("keeps the file while the package is in the middle, for the next start", async () => {
		const { value, steps, state } = machine();
		value.install = async () => {
			state.whole = false;
			return false;
		};
		expect(await upgrade("0.54.0", value)).toMatchObject({ state: "failed", reason: "broken" });
		expect(steps).not.toContain("clean");
	});
	it("finishes a package left in the middle, even in the same version", async () => {
		const { value, steps, state } = machine();
		state.whole = false;
		expect(await upgrade("0.53.0", value)).toMatchObject({ state: "done" });
		expect(steps).toEqual(["download 0.53.0", "repair /work/0.53.0.deb", "clean"]);
	});
	it("does nothing without the package", async () => {
		const { value, steps } = machine({ installed: () => null });
		expect(await upgrade("0.54.0", value)).toMatchObject({ state: "failed", reason: "refused" });
		expect(steps).toEqual([]);
	});
});

describe("after a power cut", () => {
	const installing = { state: "installing", version: "0.54.0", previous } as const;
	const interrupted = { state: "failed", version: "0.54.0", reason: "interrupted" };
	it("in the download, the old version goes on and nothing starts by itself", async () => {
		const { value, steps, records } = machine();
		await recover({ state: "downloading", version: "0.54.0" }, value);
		expect(steps).toEqual(["clean"]);
		expect(records).toEqual([interrupted]);
	});
	it("before the package was touched, the same", async () => {
		const { value, records } = machine();
		await recover(installing, value);
		expect(records).toEqual([interrupted]);
	});
	it("in the middle of the installation, finishes it", async () => {
		const { value, steps, state, records } = machine();
		state.whole = false;
		await recover(installing, value);
		expect(steps).toEqual(["download 0.54.0", "repair /work/0.54.0.deb", "clean"]);
		expect(records.at(-1)).toEqual({ state: "done", version: "0.54.0" });
	});
	it("after the installation, only tells the result", async () => {
		const { value, steps, state, records } = machine();
		state.version = "0.54.0";
		await recover(installing, value);
		expect(steps).toEqual(["clean"]);
		expect(records.at(-1)).toEqual({ state: "done", version: "0.54.0" });
	});
	it("with a new version that does not work, goes back", async () => {
		const { value, steps, state, records } = machine({ healthy: async (version) => version === previous });
		state.version = "0.54.0";
		await recover(installing, value);
		expect(steps).toEqual(["download 0.53.0", "repair /work/0.53.0.deb", "clean"]);
		expect(records.at(-1)).toMatchObject({ reason: "reverted" });
	});
	it.each([
		["in the middle", "0.53.0", false],
		["before it began", "0.54.0", true],
	])("while going back, %s, does not try the bad version again", async (_when, version, whole) => {
		const { value, steps, state, records } = machine();
		Object.assign(state, { version, whole });
		await recover({ ...installing, reverting: true }, value);
		expect(steps).toEqual(["download 0.53.0", "repair /work/0.53.0.deb", "clean"]);
		expect(records.at(-1)).toMatchObject({ version: "0.54.0", reason: "reverted" });
	});
	it("after going back, only tells the result", async () => {
		const { value, steps, records } = machine();
		await recover({ ...installing, reverting: true }, value);
		expect(steps).toEqual(["clean"]);
		expect(records.at(-1)).toMatchObject({ reason: "reverted" });
	});
	it("waits for the network and for the other updates of the system", async () => {
		const { value, steps, state, records } = machine();
		state.whole = false;
		const { install } = value;
		let busy = 5;
		value.install = async (...args) => (busy-- > 0 ? false : install(...args));
		await recover(installing, value);
		expect(steps.filter((step) => step === "pause").length).toBeGreaterThan(1);
		expect(steps.at(-1)).toBe("clean");
		expect(state.whole).toBe(true);
		expect(records.at(-1)?.state).not.toBe("installing");
	});
	it("leaves the work for the next start when it never could", async () => {
		const { value, steps, state, records } = machine({ install: async () => false });
		state.whole = false;
		await recover(installing, value);
		expect(steps).not.toContain("clean");
		expect(records.at(-1)).toMatchObject({ reason: "broken", previous });
		// And the next one goes on from there.
		const next = machine();
		next.state.whole = false;
		const last = records.at(-1);
		await recover(last ?? null, next.value);
		expect(next.records.at(-1)).toMatchObject({ reason: "reverted" });
	});
	it("checks a successful repair even on the last attempt", async () => {
		const { value, state, records } = machine();
		state.whole = false;
		const { download } = value;
		let offline = 9;
		value.download = async (target) => {
			if (offline-- > 0) throw new DownloadFailure("offline");
			return download(target);
		};
		await recover(installing, value);
		expect(records.at(-1)?.state).toBe("done");
	});
	it("never undoes a later manual installation during recovery", async () => {
		const { value, state, steps } = machine();
		state.version = "0.55.0";
		await recover({ ...installing, reverting: true }, value);
		expect(steps).toEqual(["clean"]);
	});
	it("only cleans when everything had ended", async () => {
		const { value, steps, records } = machine();
		await recover({ state: "done", version: "0.53.0" }, value);
		await recover(null, value);
		expect(steps).toEqual(["clean", "clean"]);
		expect(records).toEqual([]);
	});
});
