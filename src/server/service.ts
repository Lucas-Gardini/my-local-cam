import path from "node:path";
import { hostname } from "node:os";
import { setLanguage } from "@shared/i18n";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { encodePairing } from "@shared/pairingCode";
import type { PairedComputers, RecordingSummary } from "@shared/server.types";
import type { OfflineAlerts } from "@shared/settings.types";
import { offlineAlertsSchema } from "@shared/schemas";
import { createOfflineAlerts, INTERVAL } from "../main/alerts/offlineAlerts";
import { answers } from "../main/alerts/reach";
import { invalidateCameraSources, listCameras, toResolvedCamera, listResolvedCameras } from "../main/cameras/cameraRepository";
import { type Caller, commands as shared, runCommand } from "../main/commands";
import { onPublish, publish } from "../main/events";
import { startCameraHistory } from "../main/history";
import { registerBridgeHandlers, restartBridge, syncBridge } from "../main/ipc/bridgeHandlers";
import { learnDevices, registerCameraHandlers } from "../main/ipc/cameraHandlers";
import { registerImportHandlers } from "../main/ipc/importHandlers";
import { ensureDefaultLayout, registerLayoutHandlers } from "../main/ipc/layoutHandlers";
import { registerTalkbackStreams } from "../main/ipc/talkbackStreams";
import { closeRecordings, registerRecordings } from "../main/recordings";
import { registerRemoteAccess } from "../main/remote";
import { createAccess, type StoredDevice } from "../main/remote/access";
import { localAddresses } from "../main/remote/address";
import { INTERNAL, isServerChannel } from "../main/serverMode/places";
import { openCertificate } from "./door/certificate";
import { createDoor } from "./door/door";
import { gateKey } from "./recording/gate";
import { createAdmission } from "./viewing";
import { WEBRTC_PORT } from "../main/bridge/go2rtcConfig";
import { go2rtcBaseUrl, go2rtcService } from "../main/bridge/go2rtcService";
import { provideHost } from "../main/host";
import { unlock } from "../main/ipc/lock";
import { bridgeOutput, flushLog, logError, startLog } from "../main/log";
import { importSettingsBackup } from "../main/settings/settingsBackupService";
import { applicationStore } from "../main/storage/applicationStore";
import { z } from "zod";
import { type Commands, openControl } from "./control";
import { openJsonStore, readIfAny } from "./files";
import { openCipher } from "./key";
import { type CameraRecordingState, createRecording } from "./recording";
import { createDisks } from "./recording/disks";
import { openRecordingSettings } from "./recording/settings";

declare const __VERSION__: string;
export const version = typeof __VERSION__ === "undefined" ? "0.0.0" : __VERSION__;

export interface Places {
	data: string;
	resources: string;
	/** Where the disks are mounted. */
	disks: string;
	control: string;
	/** Where the computers of the user connect. */
	/** The only one to listen on. Without it, all of the local network. */
	address?: string;
	port: number;
}
export interface ServiceState {
	version: string;
	bridge: string;
	warnings: string[];
	disks: ReturnType<ReturnType<typeof createDisks>["describe"]>;
	computers: { name: string; connected: boolean }[];
	cameras: (CameraRecordingState & { chosenDisk: string | null; sound: boolean })[];
}

const UPDATE = 2000;
const INSPECT = 15_000;
const CLEAN = 20_000;
/** go2rtc gives up after five tries, and here nobody is looking. */
const REVIVE = 60_000;

/** The history hears from the recording this often. */
const REPORT = 5000;

const say = (message: string) => console.log(message);

export async function startService(places: Places) {
	const file = path.join(places.data, "mylocalcam.json");
	const saved = JSON.parse(readIfAny(file)?.toString("utf8") ?? "{}") as { cameras?: unknown[] };
	provideHost({
		dataFolder: places.data,
		resourcesFolder: places.resources,
		cipher: openCipher(path.join(places.data, "chave"), !!saved.cameras?.length),
		openStore: (defaults) => openJsonStore(file, defaults),
	});
	applicationStore.initialize();
	startLog();
	go2rtcService.onTrouble = bridgeOutput;
	// There is no screen to lock: each computer locks its own.
	unlock();
	setLanguage("pt");

	const settings = openRecordingSettings(path.join(places.data, "gravacao.json"));
	const disks = createDisks({
		base: places.disks,
		read: settings.disks,
		write: settings.setDisks,
		log: say,
		changed: () => recording.update(),
	});
	const recording = createRecording({
		cameras: () =>
			listCameras().flatMap((camera) => {
				const resolved = toResolvedCamera(camera);
				return resolved ? [{ id: camera.id, name: camera.name, enabled: camera.enabled, stream: resolved.highStreamName, source: resolved.highSource }] : [];
			}),
		settings,
		disks,
		bridgeUrl: go2rtcBaseUrl,
		log: say,
	});

	async function syncCameras() {
		await go2rtcService.sync(listResolvedCameras()).catch((error) => logError("go2rtc", error));
		recording.update();
	}
	const admit = createAdmission(recording.gate, (stream) => {
		const camera = listResolvedCameras().find(({ lowStreamName, highStreamName }) => stream === lowStreamName || stream === highStreamName);
		return camera ? gateKey(stream === camera.lowStreamName ? camera.lowSource : camera.highSource) : null;
	});

	const certificate = openCertificate(places.data);
	const paired = openJsonStore<{ computers: StoredDevice[] }>(path.join(places.data, "computadores.json"), { computers: [] });
	const access = createAccess({
		read: () => paired.get("computers"),
		write: (computers) => paired.set("computers", computers),
		now: Date.now,
		// A computer that stayed off for a month must not lose the server.
		validity: Number.POSITIVE_INFINITY,
	});
	const door = createDoor({
		certificate,
		access,
		about: { name: hostname(), version },
		run(channel, caller, args, language) {
			if (!isServerChannel(channel)) throw new Error("Comando desconhecido.");
			setLanguage(language);
			return runCommand(channel, caller, args);
		},
		knows: (stream) => go2rtcService.hasStream(stream),
		admit,
		bridgeUrl: go2rtcBaseUrl,
		webrtcPort: WEBRTC_PORT,
		changed: () => publish("computers"),
	});
	onPublish((kind, except) => door.publish(kind, except));

	async function pairingCode(): Promise<PairedComputers["pairing"]> {
		const pairing = access.pairing();
		const address = places.address ?? (await localAddresses())[0]?.address;
		if (!pairing || !address) return null;
		return {
			code: encodePairing({ address, port: places.port, fingerprint: certificate.fingerprint, secret: pairing.code }),
			expiresAt: pairing.expiresAt,
		};
	}
	async function restore(contents: string, password?: string) {
		const result = await importSettingsBackup(
			applicationStore,
			{
				// Who sent it already asked.
				confirmRestore: async () => true,
				confirmPlaintextExport: async () => false,
				chooseExportPath: async () => null,
				chooseImportPath: async () => "backup",
			},
			{ read: async () => contents, write: async () => {} },
			password,
		);
		if (!result.ok) throw new Error(result.message);
		invalidateCameraSources();
		ensureDefaultLayout();
		await syncCameras();
		publish("restore");
		return result.cameraCount;
	}

	registerCameraHandlers();
	registerImportHandlers();
	registerLayoutHandlers();
	registerBridgeHandlers();
	registerTalkbackStreams();
	registerRecordings();
	const history = startCameraHistory();
	// The recording sees every camera all the time, and the pages only while somebody looks.
	shared.handle(C.historyReport, () => {});
	function reportHistory() {
		const now = Date.now();
		history.report(
			"gravador",
			recording.describe().flatMap(({ id, status, since, reason }) => {
				if (status !== "recording" && status !== "failed" && status !== "refused") return [];
				const on = status === "recording";
				return [{ cameraId: id, on, downFor: on ? 0 : now - since, reason }];
			}),
		);
	}
	// Starting go2rtc again would cut the recording of every camera.
	shared.handle(C.bridgeRestart, () => (go2rtcService.getStatus().state === "ready" ? syncBridge() : restartBridge()));
	const remote = registerRemoteAccess({ admit });

	const chosenAlerts = (): OfflineAlerts => applicationStore.getSettings().offlineAlerts ?? { cameraIds: [], minutes: 2, back: false };
	const alerts = createOfflineAlerts({
		cameras: () =>
			listCameras().map(({ id, name, enabled, lowQualitySource }) => ({ id, name, enabled, source: lowQualitySource })),
		settings: chosenAlerts,
		isLocked: () => false,
		reach: answers,
		show: (title, body) => door.publish("alert", undefined, { title, body }),
	});
	shared.handle(INTERNAL.getAlerts, chosenAlerts);
	shared.handle(INTERNAL.setAlerts, (_caller, raw) => {
		applicationStore.setSettings({ ...applicationStore.getSettings(), offlineAlerts: offlineAlertsSchema.parse(raw) });
		publish("preferences");
	});
	shared.handle(INTERNAL.exportData, () => applicationStore.exportPlaintext());
	shared.handle(INTERNAL.restoreData, (_caller, contents) => restore(z.string().parse(contents)));
	shared.handle(C.recordingSummary, (): RecordingSummary => {
		const cameras = recording.describe().filter(({ status }) => status !== "paused");
		return { recording: cameras.filter(({ status }) => status === "recording").length, cameras: cameras.length, warnings: recording.warnings() };
	});
	shared.handle(C.computersList, async (): Promise<PairedComputers> => ({
		computers: access.list().map(({ id, name, lastSeen }) => ({ id, name, lastSeen, connected: door.connected(id) })),
		pairing: await pairingCode(),
	}));
	shared.handle(C.computersPair, () => {
		access.pair();
		publish("computers");
	});
	function removeComputer(id: string) {
		access.revoke(id);
		door.sweep();
		publish("computers");
	}
	shared.handle(C.computersRemove, (_caller: Caller, id) => removeComputer(z.string().max(64).parse(id)));

	function cameraNamed(name: string) {
		const key = name.trim().toLocaleLowerCase();
		const found = listCameras().filter((camera) => camera.id === name || camera.name.toLocaleLowerCase() === key);
		if (!found.length) throw new Error(`Não há câmera com o nome ${name}.`);
		if (found.length > 1) throw new Error(`Há mais de uma câmera com o nome ${name}. Use o código dela: ${found.map(({ id }) => id).join(", ")}`);
		return found[0];
	}
	const state = (): ServiceState => ({
		version,
		bridge: go2rtcService.getStatus().state,
		warnings: recording.warnings(),
		disks: disks.describe(),
		computers: access.list().map(({ id, name }) => ({ name, connected: door.connected(id) })),
		cameras: recording.describe().map((camera) => {
			const { disk, sound } = settings.camera(camera.id);
			return { ...camera, chosenDisk: disk, sound };
		}),
	});
	const text = z.string().max(4096);
	const limit = z.number().positive().nullable();
	const commands: Commands = {
		estado: async () => state(),
		async importar([contents, password]) {
			return restore(z.string().parse(contents), text.parse(password));
		},
		async parear() {
			access.pair();
			const pairing = await pairingCode();
			if (!pairing) throw new Error("O servidor está sem rede local.");
			return pairing.code;
		},
		async "computador remover"([raw]) {
			const name = text.parse(raw);
			const found = access.list().find((computer) => computer.name.toLocaleLowerCase() === name.toLocaleLowerCase());
			if (!found) throw new Error(`Não há computador com o nome ${name}.`);
			removeComputer(found.id);
		},
		"disco conferir": async ([folder, size]) => void (await disks.examine(text.parse(folder), limit.parse(size))),
		async "disco adicionar"([folder, size]) {
			const { name } = await disks.add(text.parse(folder), limit.parse(size));
			recording.update();
			return name;
		},
		"disco reserva": async ([name, on]) => disks.setReserve(text.parse(name), z.boolean().parse(on)),
		async "disco remover"([raw]) {
			const name = text.parse(raw);
			disks.remove(name);
			await recording.leaveDisk(name);
		},
		async camera([name, rawDisk, rawSound]) {
			const camera = cameraNamed(text.parse(name));
			const disk = text.nullable().optional().catch(undefined).parse(rawDisk);
			const sound = z.boolean().optional().catch(undefined).parse(rawSound ?? undefined);
			if (disk && !settings.disks().some((entry) => entry.name === disk)) throw new Error(`Não há disco com o nome ${disk}.`);
			settings.setCamera(camera.id, { ...(disk !== undefined && { disk }), ...(sound !== undefined && { sound }) });
			recording.update();
			return camera.name;
		},
	};

	const control = await openControl(places.control, commands);
	await go2rtcService.start(listResolvedCameras()).catch((error) => logError("go2rtc", error));
	await disks.inspect();
	await recording.clean();
	recording.update();
	ensureDefaultLayout();
	learnDevices();
	// The recording goes on without it, and the port may be free later.
	let listening = false;
	async function openDoor() {
		if (listening) return;
		listening = true;
		await door.listen(places.port, places.address).catch((error: Error) => {
			listening = false;
			say(`porta ${places.port}: ${error.message}`);
		});
	}
	await openDoor();

	let troubledSince = 0;
	let reviving = false;
	function watchBridge() {
		if (go2rtcService.getStatus().state !== "error") {
			troubledSince = 0;
			return;
		}
		troubledSince ||= Date.now();
		if (reviving || Date.now() - troubledSince < REVIVE) return;
		troubledSince = 0;
		reviving = true;
		void go2rtcService
			.restart(listResolvedCameras())
			.catch((error) => logError("go2rtc", error))
			.finally(() => {
				reviving = false;
			});
	}
	const timers = [
		setInterval(() => {
			recording.update();
			watchBridge();
		}, UPDATE),
		setInterval(() => void disks.inspect(), INSPECT),
		setInterval(() => void recording.clean(), CLEAN),
		setInterval(reportHistory, REPORT),
		setInterval(() => void alerts.tick().catch(() => {}), INTERVAL),
		setInterval(() => void openDoor(), INSPECT),
	];
	say(`MyLocalCam servidor ${version}: ${listCameras().length} câmeras, ${settings.disks().length} discos.`);

	let stopping: Promise<void> | null = null;
	return {
		state,
		stop: () =>
			(stopping ??= (async () => {
				for (const timer of timers) clearInterval(timer);
				// Does not wait: a command left open must not hold the end.
				void control.close();
				await Promise.all([door.close(), remote.dispose(), closeRecordings()]);
				history.dispose();
				// The files need the end of the video before go2rtc goes away.
				await recording.stop();
				await go2rtcService.stop();
				flushLog();
			})()),
	};
}
export type Service = Awaited<ReturnType<typeof startService>>;
