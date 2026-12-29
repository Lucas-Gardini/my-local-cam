import { t } from "@shared/i18n";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { BrowserWindow, dialog, shell } from "electron";
import { z } from "zod";
import { listCameras } from "../cameras/cameraRepository";
import { assertUnlocked, guarded } from "../ipc/guard";
import { notify } from "../ipc/windowHandlers";
import { applicationStore } from "../storage/applicationStore";
import { savePhoto } from "./savePhoto";

const MAX_BYTES = 64 * 1024 * 1024;
const pictureSchema = z.instanceof(Uint8Array).refine((bytes) => bytes.length <= MAX_BYTES);

function setFolder(photoFolder: string | undefined) {
	const { photoFolder: _previous, ...settings } = applicationStore.getSettings();
	applicationStore.setSettings(photoFolder ? { ...settings, photoFolder } : settings);
	notify("preferences");
}

/** The page never gives a path: the folder comes only from the system's own window. */
export function registerPhotos(): void {
	guarded.handle(IPC_CHANNELS.photosSave, async (_event, id: unknown, png: unknown) => {
		const { photoFolder } = applicationStore.getSettings();
		if (!photoFolder) return { state: "no-folder" };
		try {
			const camera = listCameras().find((candidate) => candidate.id === id);
			await savePhoto(photoFolder, camera?.name ?? "", pictureSchema.parse(png));
			return { state: "saved" };
		} catch (error) {
			return { state: "failed", message: error instanceof z.ZodError ? t("Imagem inválida.") : (error as Error).message };
		}
	});
	guarded.handle(IPC_CHANNELS.photosChooseFolder, async (event) => {
		const window = BrowserWindow.fromWebContents(event.sender);
		if (!window) return false;
		const { filePaths } = await dialog.showOpenDialog(window, {
			title: t("Pasta das fotos e dos trechos"),
			defaultPath: applicationStore.getSettings().photoFolder,
			properties: ["openDirectory", "createDirectory"],
		});
		assertUnlocked();
		if (!filePaths[0]) return false;
		setFolder(filePaths[0]);
		return true;
	});
	guarded.handle(IPC_CHANNELS.photosForgetFolder, () => setFolder(undefined));
	guarded.handle(IPC_CHANNELS.photosOpenFolder, async () => {
		const { photoFolder } = applicationStore.getSettings();
		if (photoFolder && (await shell.openPath(photoFolder))) throw new Error(t("Pasta indisponível."));
	});
}
