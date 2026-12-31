import { publish } from "./events";

/** A window of the app, or a page of a computer connected to the server. */
export interface Caller {
	id: string;
	gone(): boolean;
	/** Closed, reloaded or fell. Returns what stops listening. */
	onGone(run: () => void): () => void;
}
export type Handler = (caller: Caller, ...args: unknown[]) => unknown;

const handlers = new Map<string, Handler>();

/** What the pages can ask, without knowing whether this is the app or the recording server. */
export const commands = {
	handle(channel: string, handler: Handler): void {
		handlers.set(channel, handler);
	},
	channels: () => [...handlers.keys()],
};

/** These change what every page shows, and answer only to who asked. */
const SHARED = /^(layouts:(update|remove|restore|create|duplicate)|cameras:(setFitMode|setOrientation|reorder))$/;

export async function runCommand(channel: string, caller: Caller, args: unknown[]): Promise<unknown> {
	const handler = handlers.get(channel);
	if (!handler) throw new Error(`Comando sem resposta: ${channel}.`);
	const result = await handler(caller, ...args);
	if (SHARED.test(channel)) publish("data", caller.id);
	return result;
}

/** The same for every kind of caller: who holds it says when it is gone. */
export function createCaller(id: string) {
	const waiting = new Set<() => void>();
	let gone = false;
	return {
		caller: {
			id,
			gone: () => gone,
			onGone(run) {
				waiting.add(run);
				return () => void waiting.delete(run);
			},
		} satisfies Caller,
		leave() {
			gone = true;
			const all = [...waiting];
			waiting.clear();
			for (const run of all) run();
		},
	};
}
