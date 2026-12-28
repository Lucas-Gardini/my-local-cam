import { beforeEach, expect, it, vi } from "vitest";
import { importSettingsBackup, exportSettingsBackup } from "../src/main/settings/settingsBackupService";
const basic = { cameras: [], layouts: [], selectedLayoutId: null, visual: { theme: "light" as const } };
const store = { exportPlaintext: () => basic, importPlaintext: vi.fn(), decryptLegacyBackup: () => [] };
beforeEach(() => vi.clearAllMocks());
const dialogs = {
	confirmRestore: async () => true,
	chooseImportPath: async () => "file",
	chooseExportPath: async () => "file",
	confirmPlaintextExport: async () => false,
};
let data = "";
const files = {
	read: async () => data,
	write: async (_: string, body: string) => {
		data = body;
	},
};
it("rejects unexpected media protocols before confirmation", async () => {
	data = JSON.stringify({
		...basic,
		cameras: [
			{
				id: "c",
				name: "c",
				sourceType: "rtsp",
				xaddrs: "",
				username: "",
				password: "",
				lowQualitySource: null,
				highQualitySource: "file:///example",
				enabled: true,
				createdAt: "",
				updatedAt: "",
			},
		],
	});
	expect((await importSettingsBackup(store, dialogs, files)).ok).toBe(false);
	expect(store.importPlaintext).not.toHaveBeenCalled();
});
it("round trips protected visual settings and leaves data untouched on cancellation", async () => {
	expect((await exportSettingsBackup(store, dialogs, files, new Date(), "password123")).ok).toBe(true);
	expect(data).not.toContain("light");
	expect(
		(
			await importSettingsBackup(
				store,
				{ ...dialogs, confirmRestore: async () => false },
				files,
				"password123",
			)
		).ok,
	).toBe(false);
	expect(store.importPlaintext).not.toHaveBeenCalled();
	expect((await importSettingsBackup(store, dialogs, files, "password123")).ok).toBe(true);
	expect(store.importPlaintext).toHaveBeenCalledWith(expect.objectContaining(basic));
});

it.each([
	{
		sourceType: "http" as const,
		lowQualitySource: "http://192.168.1.20/mjpeg",
		highQualitySource: "https://192.168.1.20/mjpeg",
	},
	{
		sourceType: "tapo" as const,
		lowQualitySource: "tapo://p@192.168.1.50?subtype=1",
		highQualitySource: "tapo://u:p@192.168.1.50:443?subtype=0",
	},
	{
		sourceType: "usb" as const,
		lowQualitySource: "usb://0",
		highQualitySource: "usb://0",
	},
])("accepts valid backup sources for $sourceType", async (entry) => {
	data = JSON.stringify({
		...basic,
		cameras: [
			{
				id: "c",
				name: "c",
				xaddrs: "",
				username: "",
				password: "",
				enabled: true,
				createdAt: "",
				updatedAt: "",
				...entry,
			},
		],
	});
	expect((await importSettingsBackup(store, dialogs, files)).ok).toBe(true);
});

it.each([
	"exec:calc.exe",
	"EXEC://a",
	"ffmpeg:device?video=0#video=h264",
	"FFMPEG:rtsp://a",
	"v4l2:device?video=/dev/video0",
])("rejects dangerous backup source %s across all sourceTypes", async (bad) => {
	for (const sourceType of ["rtsp", "onvif", "dvrip", "http", "tapo", "usb"] as const) {
		data = JSON.stringify({
			...basic,
			cameras: [
				{
					id: "c",
					name: "c",
					sourceType,
					xaddrs: "",
					username: "",
					password: "",
					lowQualitySource: bad,
					highQualitySource: bad,
					enabled: true,
					createdAt: "",
					updatedAt: "",
				},
			],
		});
		const result = await importSettingsBackup(store, dialogs, files);
		expect(result.ok).toBe(false);
		expect(result.message).toBe("Fonte de vídeo incompatível no backup.");
		expect(store.importPlaintext).not.toHaveBeenCalled();
	}
});
