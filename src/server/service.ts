import path from "node:path";
import { invalidateCameraSources, listCameras, toResolvedCamera, listResolvedCameras } from "../main/cameras/cameraRepository";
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
}
export interface ServiceState {
	version: string;
	bridge: string;
	warnings: string[];
	disks: ReturnType<ReturnType<typeof createDisks>["describe"]>;
	cameras: (CameraRecordingState & { chosenDisk: string | null; sound: boolean })[];
}

const UPDATE = 2000;
const INSPECT = 15_000;
const CLEAN = 20_000;
/** go2rtc gives up after five tries, and here nobody is looking. */
const REVIVE = 60_000;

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
			const result = await importSettingsBackup(
				applicationStore,
				{
					// The command already asked.
					confirmRestore: async () => true,
					confirmPlaintextExport: async () => false,
					chooseExportPath: async () => null,
					chooseImportPath: async () => "backup",
				},
				{ read: async () => z.string().parse(contents), write: async () => {} },
				text.parse(password),
			);
			if (!result.ok) throw new Error(result.message);
			invalidateCameraSources();
			await syncCameras();
			return result.cameraCount;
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
				// The files need the end of the video before go2rtc goes away.
				await recording.stop();
				await go2rtcService.stop();
				flushLog();
			})()),
	};
}
export type Service = Awaited<ReturnType<typeof startService>>;
