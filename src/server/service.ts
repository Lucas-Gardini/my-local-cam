import path from "node:path";
import { hostname } from "node:os";
import { setLanguage, t } from "@shared/i18n";
import { IPC_CHANNELS as C } from "@shared/ipc.types";
import { encodePairing } from "@shared/pairingCode";
import type { PairedComputers, RecordingPlaces, RecordingSummary } from "@shared/server.types";
import type { OfflineAlerts } from "@shared/settings.types";
import { changeOutsideDeviceSchema, offlineAlertsSchema, outsideCamerasSchema, outsidePermissionsSchema } from "@shared/schemas";
import type { OutsideState } from "@shared/outside.types";
import type { RecordingWarning } from "@shared/recordingWarnings";
import type { Protection } from "@shared/savedRecordings";
import { createOfflineAlerts, INTERVAL } from "../main/alerts/offlineAlerts";
import { answers } from "../main/alerts/reach";
import { invalidateCameraSources, listCameras, toResolvedCamera, toViewModel, listResolvedCameras } from "../main/cameras/cameraRepository";
import { stopCameraOperations } from "../main/cameras/devices";
import { type Caller, commands as shared, runCommand } from "../main/commands";
import { onPublish, publish } from "../main/events";
import { startCameraHistory } from "../main/history";
import { registerBridgeHandlers, restartBridge, syncBridge } from "../main/ipc/bridgeHandlers";
import { learnDevices, registerCameraHandlers } from "../main/ipc/cameraHandlers";
import { registerImportHandlers } from "../main/ipc/importHandlers";
import { ensureDefaultLayout, registerLayoutHandlers } from "../main/ipc/layoutHandlers";
import { registerTalkbackStreams, talkbackTarget } from "../main/ipc/talkbackStreams";
import { closeRecordings, registerRecordings } from "../main/recordings";
import { cameraControl, registerRemoteAccess } from "../main/remote";
import type { Recordings } from "../main/remote/server";
import { createAccess, type StoredDevice } from "../main/remote/access";
import { localAddresses } from "../main/remote/address";
import { remoteLayouts } from "../main/remote/shared";
import { INTERNAL, isServerChannel } from "../main/serverMode/places";
import { openCertificate } from "./door/certificate";
import { openOutside } from "./outside";
import { createTalk } from "./outside/talk";
import { findDevice } from "./outside/devices";
import { createDoor } from "./door/door";
import { gateKey } from "./recording/gate";
import { createUpgrades } from "./upgrade";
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
import { createProtections } from "./recording/protections";
import { createSaved } from "./recording/saved";
import { openRecordingSettings } from "./recording/settings";

declare const __VERSION__: string;
export const version = typeof __VERSION__ === "undefined" ? "0.0.0" : __VERSION__;

export interface Places {
	data: string;
	resources: string;
	control: string;
	/** The only address to listen on. Without it, all of the local network. */
	address?: string;
	/** Where the computers of the user connect. */
	port: number;
	/** Video for phones with access from outside, when they are in the house. */
	directPort: number;
	/** How the program that installs is asked, and where it writes the result. */
	upgrade: { socket: string; file: string };
}
export interface ServiceState {
	version: string;
	bridge: string;
	warnings: RecordingWarning[];
	disks: ReturnType<ReturnType<typeof createDisks>["describe"]>;
	computers: { name: string; connected: boolean }[];
	outside: OutsideState;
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
	const stored = JSON.parse(readIfAny(file)?.toString("utf8") ?? "{}") as { cameras?: unknown[] };
	const cipher = openCipher(path.join(places.data, "chave"), !!stored.cameras?.length);
	provideHost({
		dataFolder: places.data,
		resourcesFolder: places.resources,
		cipher,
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
		read: settings.disks,
		write: settings.setDisks,
		log: say,
		changed: () => recording.update(),
	});
	const periods = openJsonStore<{ periods: Protection[] }>(path.join(places.data, "protegidos.json"), { periods: [] });
	const protections = createProtections({
		read: () => periods.get("periods"),
		write: (next) => periods.set("periods", next),
		disks: () => disks.settings().map(({ name, capacity }) => ({ name, capacity, catalog: disks.catalog(name) })),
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
		isProtected: protections.isProtected,
	});
	const saved = createSaved({ catalogs: disks.catalogs, protections, current: recording.current, cut: recording.cut });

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
	const upgrades = createUpgrades({ ...places.upgrade, version, changed: () => door.tellUpgrade() });
	const door = createDoor({
		upgrades,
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
		saved: saved.find,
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
	const watched: Recordings = { day: saved.day, find: saved.find, cut: saved.cut, warnings: () => recording.warnings() };
	const remote = registerRemoteAccess({ admit, recordings: watched, host: places.address });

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
	shared.handle(C.recordingPlaces, (): RecordingPlaces => ({
		disks: disks.describe().map(({ name, reserve, problem, space, used, limit }) => ({
			name, reserve, used, limit, working: problem === null, free: space?.free ?? 0, total: space?.total ?? 0,
		})),
		cameras: recording.describe().map(({ id, name, status, disk, oldest }) => {
			const { disk: chosenDisk, sound } = settings.camera(id);
			return { id, name, status, disk, oldest, chosenDisk, sound };
		}),
	}));
	shared.handle(C.recordingSetCamera, (_caller, id, raw) => {
		const camera = z.string().max(1024).parse(id);
		const change = z.strictObject({ disk: z.string().max(200).nullable().optional(), sound: z.boolean().optional() }).parse(raw);
		if (!listCameras().some((entry) => entry.id === camera)) throw new Error(t("Câmera não encontrada."));
		if (change.disk && !settings.disks().some(({ name }) => name === change.disk)) throw new Error(t("Esse disco não existe mais."));
		settings.setCamera(camera, change);
		recording.update();
		publish("recording");
	});
	const cameraId = z.string().max(1024);
	const moment = z.number().int().positive();
	shared.handle(C.savedDay, (_caller, camera, day) => saved.day(cameraId.parse(camera), z.string().regex(/^20\d\d-\d\d-\d\d$/).parse(day)));
	shared.handle(C.savedCut, (_caller, camera) => saved.cut(cameraId.parse(camera)));
	shared.handle(C.savedProtect, async (_caller, camera, from, to) => {
		await saved.protect(cameraId.parse(camera), moment.parse(from), moment.parse(to));
		publish("saved");
	});
	shared.handle(C.savedUnprotect, (_caller, id) => {
		protections.remove(z.string().max(64).parse(id));
		publish("saved");
	});
	/** Whoever is connected hears of a problem when it begins, and when it ends. */
	let warned = "[]";
	function reportWarnings() {
		const now = JSON.stringify(recording.warnings());
		if (now === warned) return;
		warned = now;
		publish("recording");
	}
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

	/** It changes with the network, so it is looked at now and then. */
	let home: string | null = null;
	const findHome = () => remote.address().then((address) => void (home = address)).catch(() => {});
	const talk = createTalk({
		// Always the SD one: a camera that hesitates when somebody speaks must not reach what is being recorded.
		target(id) {
			const camera = listResolvedCameras().find((entry) => entry.id === id);
			return camera ? talkbackTarget(camera, false) : null;
		},
		openExtra: (source) => go2rtcService.openExtra(source),
		closeExtra: (name) => go2rtcService.closeExtra(name),
		bridgeUrl: go2rtcBaseUrl,
		admit,
	});
	const outside = openOutside({
		data: places.data,
		run: path.dirname(places.control),
		cipher,
		shown: {
			known: () => listCameras().map(({ id }) => id),
			// Apart from what is shared in the local network: each phone has its own list.
			cameras: ({ cameraIds = [] }) => listCameras().filter(({ id, enabled }) => enabled && cameraIds.includes(id)).map(toViewModel),
			layouts: (allowed) => remoteLayouts(applicationStore.getLayouts(), allowed),
			recordings: watched,
			admit,
			control: cameraControl({ admit, talk }),
			bridgeUrl: () => go2rtcBaseUrl().replace(/^http/, "ws"),
			local: () => home,
		},
		home: {
			port: places.directPort,
			host: places.address,
			webrtcPort: WEBRTC_PORT,
			address: async () => places.address ?? (await localAddresses())[0]?.address,
		},
		changed: () => publish("outside"),
		log: say,
	});
	const bridgeCode = z.string().max(4096);
	shared.handle(C.outsideState, () => {
		outside.look();
		return outside.state();
	});
	shared.handle(C.outsideLink, (_caller, code) => outside.link(bridgeCode.parse(code)));
	shared.handle(C.outsideEnable, (_caller, on) => outside.enable(z.boolean().parse(on)));
	shared.handle(C.outsideForget, () => outside.forget());
	shared.handle(C.outsidePair, (_caller, cameraIds, permissions) =>
		outside.pair(outsideCamerasSchema.parse(cameraIds), outsidePermissionsSchema.parse(permissions ?? {})),
	);
	shared.handle(C.outsideChangeDevice, (_caller, id, input) => outside.changeDevice(z.string().max(64).parse(id), changeOutsideDeviceSchema.parse(input)));
	shared.handle(C.outsideRevoke, (_caller, id) => outside.revoke(z.string().max(64).nullable().parse(id)));

	function cameraNamed(name: string) {
		const key = name.trim().toLocaleLowerCase();
		const found = listCameras().filter((camera) => camera.id === name || camera.name.toLocaleLowerCase() === key);
		if (!found.length) throw new Error(`No camera named ${name}.`);
		if (found.length > 1) throw new Error(`More than one camera is named ${name}. Use its ID: ${found.map(({ id }) => id).join(", ")}`);
		return found[0];
	}
	const state = (): ServiceState => ({
		version,
		bridge: go2rtcService.getStatus().state,
		warnings: recording.warnings(),
		disks: disks.describe(),
		computers: access.list().map(({ id, name }) => ({ name, connected: door.connected(id) })),
		outside: outside.state(),
		cameras: recording.describe().map((camera) => {
			const { disk, sound } = settings.camera(camera.id);
			return { ...camera, chosenDisk: disk, sound };
		}),
	});
	const text = z.string().max(4096);
	const limit = z.number().positive().nullable();
	const commands: Commands = {
		status: async () => state(),
		async import([contents, password]) {
			return restore(z.string().parse(contents), text.parse(password));
		},
		async pair() {
			access.pair();
			const pairing = await pairingCode();
			if (!pairing) throw new Error("The server has no local network connection.");
			return pairing.code;
		},
		async "computer remove"([raw]) {
			const name = text.parse(raw);
			const found = access.list().find((computer) => computer.name.toLocaleLowerCase() === name.toLocaleLowerCase());
			if (!found) throw new Error(`No computer named ${name}.`);
			removeComputer(found.id);
		},
		async "outside link"([code]) {
			// The one typing the command reads the reason in its language.
			setLanguage("en");
			return outside.link(bridgeCode.parse(code));
		},
		"outside enable": async ([on]) => outside.enable(z.boolean().parse(on)),
		"outside forget": async () => outside.forget(),
		async "outside pair"([names, permissions]) {
			setLanguage("en");
			return outside.pair(z.array(text).parse(names).map((name) => cameraNamed(name).id), outsidePermissionsSchema.parse(permissions ?? {}));
		},
		async "outside revoke"([raw]) {
			return outside.revoke(findDevice(outside.state().devices, text.parse(raw)).id);
		},
		"disk check": async ([folder, size]) => void (await disks.examine(text.parse(folder), limit.parse(size))),
		async "disk add"([folder, size]) {
			const { name } = await disks.add(text.parse(folder), limit.parse(size));
			recording.update();
			return name;
		},
		"disk reserve": async ([name, on]) => disks.setReserve(text.parse(name), z.boolean().parse(on)),
		async "disk remove"([raw]) {
			const name = text.parse(raw);
			disks.remove(name);
			await recording.leaveDisk(name);
		},
		async camera([name, rawDisk, rawSound]) {
			const camera = cameraNamed(text.parse(name));
			const disk = text.nullable().optional().catch(undefined).parse(rawDisk);
			const sound = z.boolean().optional().catch(undefined).parse(rawSound ?? undefined);
			if (disk && !settings.disks().some((entry) => entry.name === disk)) throw new Error(`No disk named ${disk}.`);
			settings.setCamera(camera.id, { ...(disk !== undefined && { disk }), ...(sound !== undefined && { sound }) });
			recording.update();
			return camera.name;
		},
	};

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
			say(`port ${places.port}: ${error.message}`);
		});
	}
	await openDoor();
	const control = await openControl(places.control, commands);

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
	void findHome();
	const timers = [
		setInterval(() => {
			recording.update();
			reportWarnings();
			watchBridge();
			upgrades.tick();
		}, UPDATE),
		setInterval(() => void disks.inspect(), INSPECT),
		setInterval(() => void recording.clean(), CLEAN),
		setInterval(reportHistory, REPORT),
		setInterval(() => void alerts.tick().catch(() => {}), INTERVAL),
		setInterval(() => void openDoor(), INSPECT),
		setInterval(() => void findHome(), INSPECT),
	];
	say(`MyLocalCam server ${version}: ${listCameras().length} cameras, ${settings.disks().length} disks.`);

	let stopping: Promise<void> | null = null;
	return {
		state,
		stop: () =>
			(stopping ??= (async () => {
				for (const timer of timers) clearInterval(timer);
				// Does not wait: a command left open must not hold the end.
				void control.close();
				await Promise.all([door.close(), outside.dispose(), remote.dispose(), closeRecordings()]);
				talk.close();
				await stopCameraOperations();
				history.dispose();
				// The files need the end of the video before go2rtc goes away.
				await recording.stop();
				await go2rtcService.stop();
				flushLog();
			})()),
	};
}
export type Service = Awaited<ReturnType<typeof startService>>;
