import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { setLinuxAutostart } from "../src/main/settings/linuxAutostart";
import { prepareVault } from "../src/main/storage/vault";
import { x11Relaunch } from "../src/main/x11Relaunch";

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

const wayland = { WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" };
const start = (env: Record<string, string>, args: string[] = [], platform = "linux") =>
	x11Relaunch(env, ["/opt/MyLocalCam/mylocalcam", ...args], platform);

it("no Wayland, reabre uma vez pelo X11, com os mesmos argumentos", () => {
	const again = start(wayland, ["--no-sandbox"]);
	expect(again).toEqual({
		command: "/opt/MyLocalCam/mylocalcam",
		args: ["--no-sandbox", "--ozone-platform=x11"],
		env: wayland,
	});
	expect(start(wayland, again?.args)).toBeNull();
	expect(start(wayland, ["--ozone-platform=wayland"])).toBeNull();
});
it("não reabre fora do Wayland, sem X11 disponível, no Windows ou em desenvolvimento", () => {
	expect(start({ DISPLAY: ":0" })).toBeNull();
	expect(start({ WAYLAND_DISPLAY: "wayland-0" })).toBeNull();
	expect(start(wayland, [], "win32")).toBeNull();
	expect(start({ ...wayland, ELECTRON_RENDERER_URL: "http://localhost:5173" })).toBeNull();
});
it("reabre o próprio AppImage, também quando ele roda sem FUSE", () => {
	const image = { ...wayland, APPIMAGE: "/home/ana/MyLocalCam.AppImage", APPDIR: "/tmp/.mount_MyLoc" };
	expect(start(image)).toMatchObject({ command: image.APPIMAGE, env: image });
	const extracted = { ...image, APPDIR: "/tmp/appimage_extracted_ab12" };
	expect(start(extracted)?.env.APPIMAGE_EXTRACT_AND_RUN).toBe("1");
});
