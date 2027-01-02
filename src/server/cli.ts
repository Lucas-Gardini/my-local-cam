import { setLanguage } from "@shared/i18n";
import { describeWarning } from "@shared/recordingWarnings";
import type { OutsideDevice, OutsideFailure, OutsideState } from "@shared/outside.types";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { ask, isListening } from "./control";
import { FOLDER, ownFolder, parseSize } from "./recording/disks";
import type { Places, ServiceState } from "./service";
import { FAILURES } from "./texts";

const HELP = `Usage: mylocalcam-server <command>

  status                                      cameras, disks, available space and warnings
  import <file> [--yes]                        import a backup exported by the app
  pair                                        show the code to connect a computer
  computer list
  computer remove <name>                      revoke its access to the server
  disk list
  disk add <folder> [--limit 40GB]             record on the disk mounted at this folder
  disk reserve <name> [--undo]                 use only when another disk fails
  disk remove <name>                          stop using it; keep the recordings on it
  camera <name> [--disk <disk|auto>] [--audio <on|off>]
  outside                                     access from the internet through your own VPS
  outside link                                asks for the code shown by mylocalcam-bridge
  outside on | off | forget
  outside pair <camera>... [--recordings] [--control]
                                              show the code that lets a phone see only these cameras
                                              --recordings  also what was recorded of them
                                              --control     also move and speak through them
  outside devices
  outside revoke <device>                     remove its access
  upgrade                                     download, check and install the newest version
  updates                                     whether the app may update this server
  updates on | off
`;
const UPGRADES = "mylocalcam-server-upgrade.socket";
const FLAGS = ["yes", "undo", "recordings", "control"];
const VALUES = ["limit", "disk", "audio"];

export function parseArguments(typed: string[]) {
	const words: string[] = [];
	const options: Record<string, string | true> = {};
	for (let index = 0; index < typed.length; index++) {
		const word = typed[index];
		if (!word.startsWith("--")) {
			words.push(word);
			continue;
		}
		const name = word.slice(2);
		if (FLAGS.includes(name)) options[name] = true;
		else if (!VALUES.includes(name)) throw new Error(`Unknown option: ${word}.`);
		else {
			const value = typed[++index];
			if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for ${word}.`);
			options[name] = value;
		}
	}
	return { words, options };
}

const two = (value: number) => String(value).padStart(2, "0");
const clock = (at: number) => `${two(new Date(at).getHours())}:${two(new Date(at).getMinutes())}`;
const date = (at: number) => `${two(new Date(at).getDate())}/${two(new Date(at).getMonth() + 1)} ${clock(at)}`;
const size = (bytes: number) => (bytes < 1024 ** 3 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${Math.round(bytes / 1024 ** 3)} GB`);
function kept(oldest: number | null, now: number): string {
	if (oldest === null) return "no recordings";
	const days = Math.floor((now - oldest) / 86_400_000);
	if (days) return `${days} ${days === 1 ? "day kept" : "days kept"}`;
	const hours = Math.floor((now - oldest) / 3_600_000);
	return hours ? `${hours} h kept` : "less than 1 h kept";
}

function cameraLine(camera: ServiceState["cameras"][number], now: number): string {
	const { name, status, disk, audio, until, reason, oldest, lastFailure } = camera;
	const doing = {
		recording: `recording on ${disk}, ${audio ? "with audio" : "without audio"}`,
		paused: "paused",
		opening: "connecting",
		"no-disk": "no disk available",
		refused: `password rejected, retry at ${clock(until ?? now)}`,
		failed: `not recording: ${reason ? FAILURES[reason] : "no video"}`,
	}[status];
	const failure = lastFailure ? `\n      last failure: ${date(lastFailure.at)}, ${FAILURES[lastFailure.reason]}` : "";
	return `  ${name}: ${doing} · ${kept(oldest, now)}${failure}`;
}
function diskLine({ name, reserve, limit, problem, space, used }: ServiceState["disks"][number]): string {
	const kind = [reserve ? "reserve" : "", limit ? `limit of ${size(limit)}` : ""].filter(Boolean).map((text) => ` (${text})`).join("");
	return `  ${name}${kind}: ${problem ?? `${size(used)} recorded, ${size(space?.free ?? 0)} free`}`;
}
export function formatState({ version, bridge, warnings, disks, cameras }: ServiceState, now = Date.now()): string {
	return [
		`MyLocalCam server ${version}`,
		...(bridge === "ready" ? [] : ["The video service is not ready yet."]),
		"",
		"Cameras",
		...(cameras.length ? cameras.map((camera) => cameraLine(camera, now)) : ["  none. Use: mylocalcam-server import <file>"]),
		"",
		"Disks",
		...(disks.length ? disks.map(diskLine) : ["  none. Use: mylocalcam-server disk add <folder>"]),
		...(warnings.length ? ["", "Warnings", ...warnings.map((warning) => `  ${describeWarning(warning)}`)] : []),
	].join("\n");
}

const OUTSIDE_FAILURES: Record<OutsideFailure, string> = {
	unreachable: "the VPS does not answer",
	identity: "the identity of the VPS changed, so the connection was refused",
	refused: "the VPS no longer accepts this server. Create a new code there with: sudo mylocalcam-bridge link",
	busy: "the previous connection is still open on the VPS",
	"no-ssh": "the ssh program is missing",
};
export function formatOutside({ link, status, failure, direct, version }: OutsideState): string {
	if (!link) return "Not linked. Use: mylocalcam-server outside link";
	return `https://${link.name}: ${status}${failure ? ` (${OUTSIDE_FAILURES[failure]})` : ""}${direct ? `\nVideo in the home network: port ${direct}` : ""}${version === undefined ? "" : `\nVPS package: ${version ?? "older than 0.53"}`}`;
}

const outsideDevice = ({ id, name, cameraIds, recordings, control, lastSeen, lastAddress, watching }: OutsideDevice, _index: number, all: OutsideDevice[]) =>
	`  ${name}${all.filter((other) => other.name.toLocaleLowerCase() === name.toLocaleLowerCase()).length > 1 ? ` (${id})` : ""}: ${cameraIds.length} ${cameraIds.length === 1 ? "camera" : "cameras"}${recordings ? ", with recordings" : ""}${control ? ", moves and speaks" : ""}, ${watching ? "watching now" : `last seen ${date(lastSeen)}`}${lastAddress ? `, ${lastAddress}` : ""}`;

async function question(text: string, hidden = false): Promise<string> {
	// Typed by a person, a password must not appear. From another program, it comes in a line.
	const output = new Writable({ write: (chunk, _encoding, done) => (hidden ? done() : process.stderr.write(chunk, () => done())) });
	if (process.stdin.isTTY) process.stderr.write(text);
	const reader = createInterface({ input: process.stdin, output, terminal: !!process.stdin.isTTY });
	const answer = await new Promise<string>((resolve) => {
		reader.once("line", resolve);
		reader.once("close", () => resolve(""));
	});
	reader.close();
	if (hidden && process.stdin.isTTY) process.stderr.write("\n");
	return answer;
}

/** The root of a new disk belongs to the administrator, and the service has no such powers. */
function giveFolder(folder: string, data: string) {
	if (process.platform !== "linux" || process.getuid?.() !== 0) return;
	const own = path.join(folder, FOLDER);
	if (!ownFolder(own)) throw new Error(`${own} already exists with other files. Rename it or choose another folder.`);
	if (!existsSync(own)) mkdirSync(own, { mode: 0o750 });
	const { uid, gid } = statSync(data);
	const { status } = spawnSync("chown", ["-R", "--no-dereference", `${uid}:${gid}`, own]);
	if (status !== 0) throw new Error("Could not prepare the disk folder. It must use a Linux filesystem, such as ext4.");
}

export async function runCommand(typed: string[], places: Places): Promise<string> {
	// Only the CLI process sets its language; paired clients keep their own language.
	setLanguage("en");
	if (!typed.length || (typed.length === 1 && ["help", "--help", "-h"].includes(typed[0]))) return HELP;
	const { words, options } = parseArguments(typed);
	const [command, ...rest] = words;
	const send = <T = unknown>(name: string, ...args: unknown[]) => ask<T>(places.control, name, args);
	const required = (index: number, what: string) => rest[index] ?? raise(`Specify ${what}.\n\n${HELP}`);

	if (command === "status") return formatState(await send<ServiceState>("status"));
	if (command === "import") {
		const contents = readFileSync(required(0, "the backup file"), "utf8");
		const { cameras } = await send<ServiceState>("status");
		if (cameras.length && !options.yes) {
			const answer = await question(`Replace the ${cameras.length} cameras on this server? Recordings will be kept. [y/N] `);
			if (!/^y(es)?$/i.test(answer.trim())) return "Nothing was changed.";
		}
		const isProtected = contents.includes('"mylocalcam-protected"');
		const password = isProtected ? await question("Backup password: ", true) : "";
		const count = await send<number>("import", contents, password);
		return `${count} ${count === 1 ? "camera" : "cameras"} imported.`;
	}
	if (command === "pair")
		return `${await send("pair")}\n\nOn your computer, open MyLocalCam in Settings > Where the cameras are and paste the code.\nThe code is valid for 5 minutes and can only be used once.`;
	if (command === "computer") {
		if (rest[0] === "remove") {
			const name = rest.slice(1).join(" ") || raise("Specify the computer name.");
			await send("computer remove", name);
			return `Computer ${name} removed.`;
		}
		if (rest[0] !== "list" && rest.length) raise(`Unknown computer command: ${rest[0]}.\n\n${HELP}`);
		const { computers } = await send<ServiceState>("status");
		return computers.map(({ name, connected }) => `  ${name}${connected ? ": connected" : ""}`).join("\n") || "No computers connected yet. Use: mylocalcam-server pair";
	}
	if (command === "outside") {
		const [action = "status", ...typed] = rest;
		if (action === "status") return formatOutside((await send<ServiceState>("status")).outside);
		if (action === "link") {
			// Typed in the command, it would be in the list of processes and in the history of the shell.
			const code = typed.join("") || (await question("Code shown by mylocalcam-bridge: "));
			return formatOutside(await send("outside link", code || raise("Specify the code shown by mylocalcam-bridge.")));
		}
		if (action === "on" || action === "off") return formatOutside(await send("outside enable", action === "on"));
		if (action === "forget") return formatOutside(await send("outside forget"));
		if (action === "pair") {
			if (!typed.length) raise(`Specify at least one camera. Quote names with spaces.\n\n${HELP}`);
			const { link, pairing } = await send<OutsideState>("outside pair", typed, { recordings: options.recordings === true, control: options.control === true });
			const code = pairing?.code ?? raise("The code was not created.");
			return `On the phone, open https://${link?.name} and type ${code.slice(0, 4)}-${code.slice(4)}\nOn an iPhone, add it to the Home Screen first and type the code there.\nThe code is valid for 10 minutes and can only be used once.`;
		}
		if (action === "devices") return (await send<ServiceState>("status")).outside.devices.map(outsideDevice).join("\n") || "No devices yet. Use: mylocalcam-server outside pair <camera>";
		if (action === "revoke") {
			const name = typed.join(" ") || raise("Specify the device name.");
			await send("outside revoke", name);
			return `Device ${name} removed.`;
		}
		raise(`Unknown outside command: ${action}.\n\n${HELP}`);
	}
	if (command === "updates") {
		const [action] = rest;
		if (action !== undefined && action !== "on" && action !== "off") raise(`Use on or off with updates.\n\n${HELP}`);
		if (action) {
			if (process.getuid?.() !== 0) raise("Run the command with sudo.");
			const { status, stderr } = spawnSync("systemctl", [action === "on" ? "enable" : "disable", "--now", "--quiet", UPGRADES], { encoding: "utf8" });
			if (status !== 0) raise(`The system refused the change. ${stderr ?? ""}`.trim());
		}
		return isListening(places.upgrade.socket)
			? "On: the computers connected to this server can update it from the app."
			: "Off: this server is only updated here, with: sudo mylocalcam-server upgrade";
	}
	if (command === "camera") {
		const disk = options.disk;
		const sound = options.audio;
		if (disk === undefined && sound === undefined) raise(`Specify --disk or --audio.\n\n${HELP}`);
		if (sound !== undefined && sound !== "on" && sound !== "off") raise("Use on or off with --audio.");
		const automatic = /^auto$/i.test(String(disk));
		const name = await send("camera", rest.join(" ") || raise("Specify the camera name."), automatic ? null : (disk ?? false), sound === undefined ? null : sound === "on");
		return `Camera ${name} updated.`;
	}
	if (command === "disk") {
		const [action] = rest;
		if (action === "list") return (await send<ServiceState>("status")).disks.map(diskLine).join("\n") || "No disks.";
		if (action === "add") {
			if (rest.length > 2) raise("Quote the disk folder if its path contains spaces.");
			const folder = path.resolve(required(1, "the disk folder"));
			const limit = typeof options.limit === "string" ? parseSize(options.limit) : null;
			await send("disk check", folder, limit);
			giveFolder(folder, places.data);
			return `Disk ${await send("disk add", folder, limit)} in use.`;
		}
		const name = rest.slice(1).join(" ") || raise("Specify the disk name.");
		if (action === "reserve") {
			await send("disk reserve", name, !options.undo);
			return options.undo ? `Disk ${name} returned to normal use.` : `Disk ${name} will only be used when another fails.`;
		}
		if (action === "remove") {
			await send("disk remove", name);
			return `Disk ${name} no longer in use. Recordings are kept on it.`;
		}
	}
	return raise(`Unknown command: ${words.join(" ")}.\n\n${HELP}`);
}
function raise(message: string): never {
	throw new Error(message);
}
