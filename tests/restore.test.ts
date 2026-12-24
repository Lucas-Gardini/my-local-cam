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
