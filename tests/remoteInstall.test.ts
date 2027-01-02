import { expect, it } from "vitest";
// @ts-expect-error plain script of the remote page
import { cleanCode, firstStep, isApple } from "../src/main/remote/page/install.js";

const phone = { apple: true, installed: false, code: "", paired: false };
it.each([
	["who already has access sees the cameras", { ...phone, paired: true, code: "ABCDEFGH" }, "watch"],
	["an iPhone in the browser installs first, and the code stays whole", { ...phone, code: "ABCDEFGH" }, "install"],
	["the app installed in an iPhone asks for the code", { ...phone, installed: true }, "type"],
	["an iPhone in the browser without a code", phone, "type"],
	["another device uses the code of the link at once", { ...phone, apple: false, code: "ABCDEFGH" }, "redeem"],
	["also after installing", { ...phone, apple: false, installed: true, code: "ABCDEFGH" }, "redeem"],
	["another device without a code", { ...phone, apple: false }, "type"],
])("%s", (_name, state, step) => {
	expect(firstStep(state)).toBe(step);
});
it("recognizes an iPad that presents itself as a Mac", () => {
	const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15";
	expect(isApple({ userAgent: mac, maxTouchPoints: 5 })).toBe(true);
	expect(isApple({ userAgent: mac, maxTouchPoints: 0 })).toBe(false);
	expect(isApple({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", maxTouchPoints: 5 })).toBe(true);
	expect(isApple({ userAgent: "Mozilla/5.0 (Linux; Android 15)", maxTouchPoints: 5 })).toBe(false);
});
it("reads the code of the link however it was written, and ignores what is not one", () => {
	for (const typed of ["#ABCDEFGH", "#abcd-efgh", "#abcd%20efgh"]) expect(cleanCode(typed)).toBe("ABCDEFGH");
	for (const other of ["", "#", "#top", "#%E0%A4%A", "#ABCDEFGHJ"]) expect(cleanCode(other)).toBe("");
});
