import { z } from "zod";
import { openJsonStore } from "../files";

const diskSchema = z.object({
	/** Written in the disk itself too, so another one in its place is noticed. */
	id: z.string(),
	name: z.string(),
	folder: z.string(),
	/** In bytes. Null uses the whole disk, which then must be mounted. */
	limit: z.number().positive().nullable(),
	reserve: z.boolean(),
	/** As it was when added, so that the cameras do not move around. */
	capacity: z.number().positive(),
});
export type DiskSettings = z.infer<typeof diskSchema>;
const cameraSchema = z.object({ disk: z.string().nullable(), sound: z.boolean() });
export type CameraRecording = z.infer<typeof cameraSchema>;
export const RECORDING_DEFAULT: CameraRecording = { disk: null, sound: true };

const settingsSchema = z.object({ disks: z.array(diskSchema), cameras: z.record(z.string(), cameraSchema) });
type RecordingSettings = z.infer<typeof settingsSchema>;

export function openRecordingSettings(file: string) {
	const store = openJsonStore<RecordingSettings>(file, { disks: [], cameras: {} });
	settingsSchema.parse(store.store);
	return {
		disks: () => store.get("disks"),
		setDisks: (disks: DiskSettings[]) => store.set("disks", disks),
		camera: (id: string): CameraRecording => store.get("cameras")[id] ?? RECORDING_DEFAULT,
		setCamera: (id: string, change: Partial<CameraRecording>) =>
			store.set("cameras", { ...store.get("cameras"), [id]: { ...(store.get("cameras")[id] ?? RECORDING_DEFAULT), ...change } }),
	};
}
export type RecordingSettingsStore = ReturnType<typeof openRecordingSettings>;
