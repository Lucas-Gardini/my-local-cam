import { t } from "@shared/i18n";
import type { CameraViewModel } from "@shared/camera.types";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import type { CameraLayout } from "@shared/layout.types";
import type { RecordingSummary, ServerState } from "@shared/server.types";
import type { OfflineAlerts } from "@shared/settings.types";
import { z } from "zod";
import { request } from "node:https";
import type { IncomingMessage } from "node:http";
import { describeWarning } from "@shared/recordingWarnings";
import { showNotice } from "../alerts";
import { catalog } from "../catalog";
import { type Caller, createCaller, runCommand } from "../commands";
import { publish } from "../events";
import { host } from "../host";
import { guarded, isLocked } from "../ipc/guard";
import { logError } from "../log";
import { isPrivateAddress } from "../remote/address";
import { createVersionedBackup, type SettingsBackupContents } from "../settings/settingsBackupService";
import { applicationStore } from "../storage/applicationStore";
import { connection, createLink, type Link, type Target } from "./link";
import { pairWith } from "./pair";
import { INTERNAL, placeOf } from "./places";
import { openTunnel, type Tunnel } from "./tunnel";

const TUNNEL_RETRY = 5000;
const app = createCaller("app").caller;
const noticeSchema = z.object({ title: z.string(), body: z.string() });

let link: Link | null = null;
let tunnel: Promise<Tunnel | null> | null = null;
let alerts: OfflineAlerts | null = null;
let server: Target | null = null;
/** Already shown by the system, so that each problem is told once. */
let told = new Set<string>();

const isActive = () => !!applicationStore.getServer()?.active;
const call = <T>(channel: string, ...args: unknown[]) =>
	link ? (link.call(channel, app, args) as Promise<T>) : Promise.reject<T>(new Error(t("Servidor sem resposta.")));

/** Something stopped recording, now or while this computer was away. */
async function tellWarnings(): Promise<void> {
	const { warnings } = await call<RecordingSummary>(C.recordingSummary).catch(() => ({ warnings: null }));
	if (!warnings) return;
	const texts = warnings.map(describeWarning);
	const news = texts.filter((text) => !told.has(text));
	told = new Set(texts);
	if (news.length) showNotice(t("Servidor de gravação"), news.join("\n"));
}

/** Before the pages hear of a change, what the rest of the app knows must follow it. */
async function refresh(using: Link | null): Promise<void> {
	try {
		const [cameras, layouts, chosen] = await Promise.all([
			call<CameraViewModel[]>(C.camerasList),
			call<CameraLayout[]>(C.layoutsList),
			call<OfflineAlerts>(INTERNAL.getAlerts),
		]);
		if (link !== using) return;
		catalog.show({ cameras, layouts });
		alerts = chosen;
	} catch {
		// The connection fell, and the next one starts over.
	}
}

function connect(): void {
	const paired = applicationStore.getServer();
	if (link || !paired?.active || isLocked()) return;
	const target = { ...paired, token: host().cipher.decrypt(paired.token) };
	server = target;
	catalog.show({ cameras: [], layouts: [] });
	let fell = false;
	const current = createLink({
		target,
		async event(kind, page, data) {
			if (link !== current) return;
			if (kind === "alert") {
				const { title, body } = noticeSchema.parse(data);
				return showNotice(title, body);
			}
			if (kind === "recording") void tellWarnings();
			if (kind === "data" || kind === "restore") await refresh(current);
			publish(kind, page);
		},
		async changed(state) {
			if (link !== current) return;
			if (state !== "connected") {
				fell = true;
				publish("server");
				return (await tunnel)?.drop();
			}
			await refresh(current);
			if (link !== current) return;
			for (const kind of ["server", "data", "preferences", "remote"]) publish(kind);
			// The videos opened before the fall are dead, even the ones that still look alive.
			if (fell) publish("resume");
			fell = false;
			void tellWarnings();
		},
		told() {
			if (link === current) publish("server");
		},
	});
	link = current;
	const open = (): Promise<Tunnel | null> =>
		openTunnel(current, target).catch((error) => {
			// Something else has the port, like the go2rtc that is still closing.
			logError("túnel do servidor", error);
			setTimeout(() => {
				if (link === current) tunnel = open();
			}, TUNNEL_RETRY).unref();
			return null;
		});
	tunnel = open();
}
async function disconnect(): Promise<void> {
	const closing = [link, tunnel] as const;
	link = null;
	tunnel = null;
	closing[0]?.close();
	await (await closing[1])?.close();
}

/** What the server starts and this computer ends. */
const adapted: Record<string, (caller: Caller, args: unknown[]) => Promise<unknown>> = {
	async [C.layoutsGetSelected](caller) {
		const layouts = (await link?.call(C.layoutsList, caller, [])) as CameraLayout[] | undefined;
		return layouts?.find(({ id }) => id === applicationStore.getSelectedLayoutId()) ?? layouts?.[0] ?? null;
	},
	async [C.layoutsSelect](_caller, [id]) {
		applicationStore.setSelectedLayoutId(z.string().max(1024).parse(id));
	},
	async [C.bridgeGetStatus](caller) {
		const baseUrl = await runCommand(C.bridgeGetBaseUrl, caller, []);
		if (link?.state() !== "connected") return { state: "error", baseUrl, message: t("Servidor sem resposta.") };
		return { ...((await link.call(C.bridgeGetStatus, caller, [])) as object), baseUrl };
	},
};

export const serverMode = {
	active: isActive,
	connect,
	disconnect,
	call,
	/** A file of the server. Ends with the signal. */
	get(path: string, signal: AbortSignal): Promise<IncomingMessage> {
		const target = server;
		if (!link || !target) return Promise.reject(new Error(t("Servidor sem resposta.")));
		return new Promise((resolve, reject) => {
			request({ host: target.address, port: target.port, path, signal, ...connection(target) }, (response) => {
				if (response.statusCode === 200) return resolve(response);
				response.resume();
				reject(new Error(t("O servidor não tem mais esse vídeo.")));
			})
				.once("error", () => reject(new Error(t("Servidor sem resposta."))))
				.end();
		});
	},
	/** Null while the cameras of this computer are in use. */
	alerts: () => (isActive() ? alerts : null),
	async setAlerts(next: OfflineAlerts): Promise<void> {
		await call(INTERNAL.setAlerts, next);
		alerts = next;
	},
	/** Who answers a page, when it is not this computer. */
	forward(channel: string) {
		const place = placeOf(channel);
		if (place === "computer" || !isActive()) return null;
		return (_channel: string, caller: Caller, args: unknown[]): Promise<unknown> => {
			if (place === "adapted") return adapted[channel](caller, args);
			return link ? link.call(channel, caller, args) : Promise.reject(new Error(t("Servidor sem resposta.")));
		};
	},
};

/** USB cameras are plugged here, and the server would never see them. */
function contentsToCopy(): SettingsBackupContents {
	const { cameras, layouts, visual } = applicationStore.exportPlaintext();
	const sent = cameras.filter(({ sourceType }) => sourceType !== "usb");
	const known = new Set(sent.map(({ id }) => id));
	return {
		visual,
		cameras: sent,
		layouts: layouts.map((layout) => ({ ...layout, tiles: layout.tiles.filter(({ cameraId }) => known.has(cameraId)) })),
		selectedLayoutId: null,
	};
}

interface Dependencies {
	/** The newest version known, without asking anyone. */
	newest(): string;
	/** Ends every video and everything that points to the cameras in use. */
	leave(): Promise<void>;
	/** The other side is in place: opens what it needs and draws the windows again. */
	arrive(): Promise<void>;
}

export function registerServerMode({ newest, leave, arrive }: Dependencies): void {
	let changing: Promise<void> | null = null;
	async function change(active: boolean) {
		if (isActive() === active) return;
		if (active && !applicationStore.getServer()) throw new Error(t("Conecte a um servidor primeiro."));
		await leave();
		await disconnect();
		applicationStore.switchSide(active);
		if (!active) catalog.show(null);
		alerts = null;
		await arrive();
	}
	const use = (active: boolean) => {
		changing = (changing ?? Promise.resolve()).catch(() => {}).then(() => change(active));
		return changing;
	};
	/** A new address or a new access, with the same server on screen. */
	async function renew() {
		if (!isActive()) return publish("server");
		await disconnect();
		connect();
		publish("server");
	}
	const outcome = async (work: () => Promise<void>) => {
		try {
			await work();
			return { ok: true };
		} catch (error) {
			return { ok: false, message: (error as Error).message };
		}
	};

	guarded.handle(C.serverState, (): ServerState => {
		const server = applicationStore.getServer();
		const active = isActive();
		const state = active ? (link?.state() ?? "lost") : null;
		const localCameras = applicationStore.getCameras().length;
		return {
			paired: server ? { name: server.name, address: server.address } : null,
			active,
			link: state,
			localCameras,
			canCopy: state === "connected" && !catalog.cameras().length && localCameras > 0,
			version: link?.about()?.version ?? null,
			newest: newest(),
			upgrade: link?.about()?.upgrade ?? null,
		};
	});
	guarded.handle(C.serverPair, (_event, code: unknown) =>
		outcome(async () => {
			const { token, ...found } = await pairWith(z.string().max(500).parse(code));
			const before = applicationStore.getServer();
			// While the server is in use, `other` holds what belongs to this computer.
			const keep = before && (before.active || before.certificate === found.certificate);
			applicationStore.setServer({
				...found,
				token: host().cipher.encrypt(token),
				active: !!before?.active,
				...(keep && before.other && { other: before.other }),
			});
			await renew();
		}),
	);
	guarded.handle(C.serverUse, (_event, active: unknown) => use(z.boolean().parse(active)));
	guarded.handle(C.serverMove, async (_event, raw: unknown) => {
		const address = z.string().trim().max(64).parse(raw);
		const server = applicationStore.getServer();
		if (!server) return;
		if (!isPrivateAddress(address)) throw new Error(t("Digite um endereço da rede local, como 192.168.0.10."));
		applicationStore.setServer({ ...server, address });
		await renew();
	});
	guarded.handle(C.serverForget, async () => {
		await use(false);
		applicationStore.setServer(undefined);
		publish("server");
	});
	guarded.handle(C.serverUpgrade, () => {
		if (!link) throw new Error(t("Servidor sem resposta."));
		link.upgrade(newest());
	});
	guarded.handle(C.serverCopy, () =>
		outcome(async () => {
			if ((await call<CameraViewModel[]>(C.camerasList)).length) throw new Error(t("O servidor já tem câmeras."));
			await call(INTERNAL.restoreData, JSON.stringify(createVersionedBackup(contentsToCopy())));
		}),
	);
}
