import { EventEmitter } from "node:events";
import { expect, it } from "vitest";
import { createCaptureShield } from "../src/main/captureShield";

class Window extends EventEmitter {
	calls: boolean[] = [];
	setContentProtection(on: boolean) {
		this.calls.push(on);
	}
}

it("não mexe nas janelas antes da resposta, e depois trata cada tipo separado", () => {
	let hidden: { main: boolean; floating: boolean } | undefined;
	const shield = createCaptureShield(() => hidden, true);
	const [main, floating] = [new Window(), new Window()];
	shield.add(main, "main");
	shield.add(floating, "floating");
	expect([main.calls, floating.calls]).toEqual([[], []]);
	hidden = { main: false, floating: true };
	shield.apply();
	expect([main.calls, floating.calls]).toEqual([[], [true]]);
	hidden = { main: false, floating: false };
	shield.apply();
	expect([main.calls, floating.calls]).toEqual([[], [true, false]]);
});
it("uma janela nova já nasce protegida, e reaparecer protege de novo", () => {
	const shield = createCaptureShield(() => ({ main: true, floating: true }), true);
	const window = new Window();
	shield.add(window, "floating");
	expect(window.calls).toEqual([true]);
	window.emit("show");
	expect(window.calls).toEqual([true, true]);
	window.emit("closed");
	shield.apply();
	expect(window.calls).toHaveLength(2);
});
it("onde o sistema não oferece isso, nada é prometido nem chamado", () => {
	const shield = createCaptureShield(() => ({ main: true, floating: true }), false);
	const window = new Window();
	shield.add(window, "main");
	expect([shield.available, window.calls]).toEqual([false, []]);
});
