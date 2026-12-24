import { expect, it } from "vitest";
import { bindPtz } from "../src/renderer/src/lib/ptz";

it("interrompe movimento ao perder o foco, soltar e desmontar", () => {
	const target = new EventTarget();
	const moves: string[] = [];
	const ptz = bindPtz(target, (action) => moves.push(action));
	ptz.move("up");
	target.dispatchEvent(new Event("blur"));
	ptz.stop();
	ptz.move("left");
	ptz.stop();
	ptz.move("out");
	ptz.dispose();
	expect(moves).toEqual(["up", "stop", "left", "stop", "out", "stop"]);
});
