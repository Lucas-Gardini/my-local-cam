import { expect, it, vi } from "vitest";
import { createSessionLock } from "../src/main/sessionLock";

function setup(state = { locked: false, hasPassword: true, withSystem: true }) {
	const conceal = vi.fn(() => expect(state.locked).toBe(true));
	const session = createSessionLock({
		isLocked: () => state.locked,
		hasPassword: () => state.hasPassword,
		withSystem: () => state.withSystem,
		lock: () => {
			state.locked = true;
		},
		conceal,
	});
	return { state, conceal, session };
}

it("bloqueia agora: primeiro tranca, depois encerra os vídeos", () => {
	const { state, conceal, session } = setup();
	session.lockNow();
	expect(state.locked).toBe(true);
	expect(conceal).toHaveBeenCalledOnce();
});

it("sem senha não bloqueia, porque ninguém conseguiria abrir", () => {
	const { state, conceal, session } = setup({ locked: false, hasPassword: false, withSystem: true });
	session.lockNow();
	session.systemLocked();
	expect(state.locked).toBe(false);
	expect(conceal).not.toHaveBeenCalled();
});

it("já bloqueado, não repete o encerramento", () => {
	const { conceal, session } = setup({ locked: true, hasPassword: true, withSystem: true });
	session.lockNow();
	expect(conceal).not.toHaveBeenCalled();
});

it("só acompanha o bloqueio do sistema quando a opção está ligada", () => {
	const { state, session } = setup({ locked: false, hasPassword: true, withSystem: false });
	session.systemLocked();
	expect(state.locked).toBe(false);
	state.withSystem = true;
	session.systemLocked();
	expect(state.locked).toBe(true);
});
