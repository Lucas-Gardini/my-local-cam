import net from "node:net";
import type { ServerUpgrade, UpgradeProgress } from "@shared/server.types";
import { isNewer, VERSION } from "@shared/versions";
import { addressOf, isListening } from "./control";
import { readUpgradeState } from "./upgradeState";

const MINUTE = 60_000;
/** systemd starts the other program right away. */
const ANSWER = 20_000;
/** For how long each one is still news. A program that died leaves the first two written. */
const NEWS = { downloading: 30 * MINUTE, installing: 30 * MINUTE, done: 10 * MINUTE, failed: 24 * 60 * MINUTE };

interface Dependencies {
	/** Of systemd, and there only after the administrator turned it on. */
	socket: string;
	/** Written by the program that installs. */
	file: string;
	version: string;
	changed(): void;
	now?(): number;
}

/** Asks for an update and tells how it goes. The service itself has no power to install anything. */
export function createUpgrades({ socket, file, version, changed, now = Date.now }: Dependencies) {
	let asked: { version: string; at: number } | null = null;
	let unanswered: { version: string; at: number } | null = null;

	function progress(): UpgradeProgress | null {
		const last = readUpgradeState(file);
		if (asked && last && last.at >= asked.at) asked = null;
		if (asked && now() - asked.at >= ANSWER) {
			unanswered = asked;
			asked = null;
		}
		if (asked) return { state: "downloading", version: asked.version };
		const latest = unanswered && (!last || unanswered.at > last.at) ? ({ ...unanswered, state: "failed", reason: "unanswered" } as const) : last;
		if (!latest || now() - latest.at > NEWS[latest.state]) return null;
		if (latest.state === "done" ? latest.version !== version : !isNewer(latest.version, version)) return null;
		const { at, ...shown } = latest;
		return shown;
	}
	const view = (): ServerUpgrade => ({ enabled: isListening(socket), progress: progress() });
	let told = JSON.stringify(view());
	function tick() {
		const next = JSON.stringify(view());
		if (next === told) return;
		told = next;
		changed();
	}

	return {
		view,
		tick,
		/** Silent when it cannot: what the computer shows comes from `view`. */
		request(wanted: string) {
			const { enabled, progress: current } = view();
			if (!enabled || !VERSION.test(wanted) || !isNewer(wanted, version)) return;
			if (current?.state === "downloading" || current?.state === "installing") return;
			asked = { version: wanted, at: now() };
			const client = net.connect(addressOf(socket), () => client.end(`${wanted}\n`));
			client.on("error", () => {});
			client.resume();
			tick();
		},
	};
}
export type Upgrades = ReturnType<typeof createUpgrades>;
