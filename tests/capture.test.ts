import { expect, it, vi } from "vitest";
import { copyFrame } from "../src/renderer/src/lib/capture";

it("envia um único PNG para a área de transferência", async () => {
	const png = new Blob(["frame"], { type: "image/png" });
	const write = vi.fn();
	vi.stubGlobal(
		"ClipboardItem",
		class {
			constructor(public data: Record<string, Blob>) {}
		},
	);
	vi.stubGlobal("navigator", { clipboard: { write } });
	try {
		await copyFrame(png);
		expect(write).toHaveBeenCalledWith([{ data: { "image/png": png } }]);
		write.mockRejectedValueOnce(new Error("denied"));
		await expect(copyFrame(png)).rejects.toThrow("denied");
	} finally {
		vi.unstubAllGlobals();
	}
});
