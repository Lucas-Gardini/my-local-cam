import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { UpgradeFailure, UpgradeProgress } from "@shared/server.types";
import { VERSION } from "@shared/versions";
import { DownloadFailure, downloadRelease, hashFile } from "../main/updates/download";
import { ORIGIN, REPOSITORY } from "../main/updates/origin";
import { verifyProvenance } from "../main/updates/provenance";
import { fetchLatestVersion } from "../main/updates/updateChecker";
import { readIfAny, writeAtomic } from "../server/files";
import { readUpgradeState } from "../server/upgradeState";
import { type Machine, recover, upgrade } from "./run";

// Runs as root, from the package of the server and from the one of the VPS, in the Node.js of each one.
const PACKAGES = {
	server: { name: "mylocalcam-server", file: (version: string) => `MyLocalCam-Server-${version}-amd64.deb` },
	bridge: { name: "mylocalcam-bridge", file: (version: string) => `MyLocalCam-Bridge-${version}-all.deb` },
};
const TEXTS: Record<UpgradeFailure, string> = {
	offline: "The download failed. Check the internet connection and try again.",
	origin: "The origin of the package could not be confirmed, and it was not installed.",
	space: "There is not enough space to download the new version.",
	refused: "The version asked for is not newer than the installed one.",
	install: "The installation failed. The previous version is still working.",
	reverted: "The new version did not work, and the previous one is back.",
	broken: "The installation failed and the service does not answer. Install the package by hand.",
	held: "The administrator has put this package on hold.",
	interrupted: "The update was interrupted. Nothing was changed.",
	unanswered: "The update did not start.",
};
/** The service may take a minute to finish its files before it restarts. */
const HEALTHY = 90_000;
const ENV = {
	PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
	LC_ALL: "C",
	DEBIAN_FRONTEND: "noninteractive",
	// It would restart this same program, whose Node.js has just been replaced.
	NEEDRESTART_SUSPEND: "1",
};

const [kind, mode] = process.argv.slice(2);
if (kind !== "server" && kind !== "bridge") throw new Error("Unknown package.");
const { name, file: fileOf } = PACKAGES[kind];
const folder = `/var/lib/${name}-upgrade`;
const work = path.join(folder, "work");
const stateFile = path.join(folder, "state.json");
const query = (command: string, ...args: string[]) => spawnSync(command, args, { env: ENV, encoding: "utf8", timeout: 30_000 });
const run = (command: string, ...args: string[]) => spawnSync("setsid", [command, ...args], { env: ENV, stdio: "ignore" }).status === 0;

const machine: Machine = {
	installed() {
		const [version, status] = query("dpkg-query", "-W", "-f", "${Version}|${Status}", name).stdout.split("|");
		return VERSION.test(version) ? { version, whole: status.endsWith(" ok installed"), held: status.startsWith("hold ") } : null;
	},
	async download(version) {
		// Only root enters this folder, so nobody changes the file between the check and the installation.
		const file = path.join(work, fileOf(version));
		const proof = `${file}.sha256`;
		const known = readIfAny(proof)?.toString();
		// Left by a power cut, and already checked.
		if (known && existsSync(file) && (await hashFile(file)) === known) return file;
		console.log(`Downloading ${name} ${version}.`);
		rmSync(work, { recursive: true, force: true });
		mkdirSync(work, { mode: 0o700 });
		const { sha256 } = await downloadRelease({
			repository: REPOSITORY,
			version,
			name: fileOf(version),
			folder: path.join(work, "new"),
			signal: new AbortController().signal,
			verify: (attestation, built) => verifyProvenance(attestation, built, ORIGIN),
		});
		const fields = query("dpkg-deb", "--show", "--showformat=${Package} ${Version}", path.join(work, "new", fileOf(version))).stdout;
		if (fields !== `${name} ${version}`) throw new DownloadFailure("origin");
		renameSync(path.join(work, "new", fileOf(version)), file);
		writeAtomic(proof, sha256);
		if ((await hashFile(file)) !== sha256) throw new DownloadFailure("origin");
		console.log("Origin confirmed.");
		return file;
	},
	async install(file, repair) {
		process.on("SIGHUP", () => {});
		process.on("SIGINT", () => {});
		// apt also brings what a new version may need, but refuses a package left in the middle.
		// dpkg does not wait for its lock, which the updates of the system may hold, mostly when it turns on.
		if (repair) {
			for (let tries = 0; tries < 4; tries++) {
				if (tries) await wait(15_000);
				if (run("dpkg", "--install", file)) return true;
			}
			return false;
		}
		return run("apt-get", "install", "-y", "-q", "--no-install-recommends", "--no-remove", "-o", "DPkg::Lock::Timeout=120", file);
	},
	async healthy(version) {
		// The package of the VPS has no service: its own script keeps the previous site if nginx refuses the new one.
		if (kind === "bridge") return true;
		let stable = "";
		let count = 0;
		for (const end = Date.now() + HEALTHY; Date.now() < end; await wait(1000)) {
			const { stdout } = spawnSync("/usr/bin/mylocalcam-server", ["status"], { env: ENV, encoding: "utf8", timeout: 5000 });
			const pid = query("systemctl", "show", "-p", "MainPID", "--value", name).stdout?.trim();
			if (!pid || pid === "0" || stdout?.split("\n")[0] !== `MyLocalCam server ${version}` || stdout.includes("The video service is not ready yet.")) {
				count = 0;
				continue;
			}
			count = pid === stable ? count + 1 : 1;
			stable = pid;
			if (count >= 5) return true;
		}
		return false;
	},
	pause: () => wait(15_000),
	record: (progress) => writeAtomic(stateFile, JSON.stringify({ ...progress, at: Date.now() }), 0o644),
	clean: () => rmSync(work, { recursive: true, force: true }),
};

/** One line from the service, which may be in the hands of someone else. */
async function readAsked(): Promise<string> {
	let text = "";
	const late = setTimeout(() => process.stdin.destroy(), 5000);
	try {
		for await (const chunk of process.stdin) {
			text += chunk;
			if (text.length > 32 || text.includes("\n")) break;
		}
	} catch {
		// Too late.
	}
	clearTimeout(late);
	return text.replace(/\n$/, "");
}
function tell(outcome: UpgradeProgress, before: string | undefined) {
	if (outcome.state === "failed") {
		console.error(TEXTS[outcome.reason]);
		process.exitCode = 1;
	} else console.log(`${name} updated from ${before} to ${outcome.version}.`);
}

process.umask(0o022);
mkdirSync(folder, { recursive: true, mode: 0o755 });
const before = machine.installed();
if (mode === "--recover") await recover(readUpgradeState(stateFile), machine);
else if (mode === "--socket") tell(await upgrade(await readAsked(), machine), before?.version);
else {
	const latest = await fetchLatestVersion(REPOSITORY).catch(() => null);
	if (!latest) {
		console.error(TEXTS.offline);
		process.exitCode = 1;
	} else if (before?.whole && before.version === latest) console.log(`${name} ${latest} is already the newest version.`);
	else tell(await upgrade(latest, machine), before?.version);
}
// Nothing may hold it open, like the other side of the socket.
process.exit();
