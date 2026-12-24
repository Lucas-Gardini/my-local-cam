import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { setLinuxAutostart } from "../src/main/settings/linuxAutostart";
import { prepareVault } from "../src/main/storage/vault";

it("cria e remove o arquivo de início automático", async () => {
	const config = await mkdtemp(join(tmpdir(), "mlc-autostart-"));
	try {
		setLinuxAutostart(true, "/home/ana/Meus Apps/My$Cam.AppImage", config);
		const file = join(config, "autostart", "mylocalcam.desktop");
		const text = await readFile(file, "utf8");
		expect(text).toContain("[Desktop Entry]\nType=Application\n");
		expect(text).toContain('Exec="/home/ana/Meus Apps/My\\\\$Cam.AppImage"\n');
		setLinuxAutostart(false, "/x", config);
		await expect(readFile(file)).rejects.toThrow();
		expect(() => setLinuxAutostart(false, "/x", config)).not.toThrow();
	} finally {
		await rm(config, { recursive: true });
	}
});

const storage = (available: boolean) => {
	let plain = false;
	return {
		isEncryptionAvailable: () => available || plain,
		setUsePlainTextEncryption: vi.fn((on: boolean) => {
			plain = on;
		}),
	};
};
it("no Linux sem cofre de senhas, continua funcionando e avisa", () => {
	const s = storage(false);
	expect(prepareVault(s, "linux")).toBe("weak");
	expect(s.isEncryptionAvailable()).toBe(true);
});
it("usa o cofre quando ele existe", () => {
	const s = storage(true);
	expect(prepareVault(s, "linux")).toBe("protected");
	expect(s.setUsePlainTextEncryption).not.toHaveBeenCalled();
});
it("nunca enfraquece a proteção no Windows", () => {
	const s = storage(false);
	expect(prepareVault(s, "win32")).toBe("protected");
	expect(s.setUsePlainTextEncryption).not.toHaveBeenCalled();
});
