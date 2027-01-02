import { getLanguage, t } from "@shared/i18n";
import type { LinkState, ServerUpgrade } from "@shared/server.types";
import { WebSocket } from "ws";
import { z } from "zod";
import type { Caller } from "../commands";
import { decodeWire, encodeWire, PROTOCOL, trimArguments } from "../wire";

export interface Target {
	address: string;
	port: number;
	/** The only one accepted: it was checked against the pairing code. */
	certificate: string;
	token: string;
}
interface Dependencies {
	target: Target;
	/** `page` is the one that made the change, when it is of this computer. */
	event(kind: string, page: string | undefined, data: unknown): void;
	changed(state: LinkState): void;
	/** What `about` answers is another. */
	told?(): void;
	delays?: number[];
	silence?: number;
}

const HANDSHAKE = 5000;
/** The server says something every 5 seconds. */
const SILENCE = 13_000;
// Something unknown, from a newer server, must not hide that it answered.
const upgradeSchema = z
	.object({
		enabled: z.boolean(),
		progress: z
			.union([
				z.object({ state: z.enum(["downloading", "installing", "done"]), version: z.string() }),
				z.object({
					state: z.literal("failed"),
					version: z.string(),
					reason: z.enum(["offline", "origin", "space", "refused", "install", "reverted", "broken", "held", "interrupted", "unanswered"]).catch("install"),
				}),
			])
			.nullable()
			.catch(null),
	})
	.nullable()
	.default(null)
	.catch(null);
const messageSchema = z.union([
	z.object({ hello: z.object({ protocol: z.number(), version: z.string(), name: z.string(), id: z.string(), upgrade: upgradeSchema }) }),
	z.object({ upgrade: z.custom((value) => value !== undefined).pipe(upgradeSchema) }),
	z.object({ event: z.string(), except: z.string().optional(), data: z.unknown().optional() }),
	z.object({ id: z.number(), error: z.string() }),
	z.object({ id: z.number(), result: z.unknown() }),
]);

/** What every connection to the server has in common. */
export const connection = ({ certificate, token }: Pick<Target, "certificate" | "token">) => ({
	ca: certificate,
	// The certificate itself is the identity: the address may change.
	checkServerIdentity: () => undefined,
	headers: { Authorization: `Bearer ${token}` },
});
const unanswered = () => new Error(t("Servidor sem resposta."));

/** The commands of this computer to the server. Comes back by itself, for as long as it is not closed. */
export function createLink({ target, event, changed, told = () => {}, delays = [1000, 2000, 4000, 8000, 15_000], silence = SILENCE }: Dependencies) {
	const origin = `wss://${target.address}:${target.port}`;
	const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
	const pages = new Set<string>();
	let state: LinkState = "connecting";
	let socket: WebSocket | null = null;
	let own = "";
	/** Stays after a fall: an update restarts the server. */
	let about: { version: string; upgrade: ServerUpgrade | null } | null = null;
	let count = 0;
	let tries = 0;
	let timer: NodeJS.Timeout | undefined;
	let closed = false;
	let waiting: (() => void)[] = [];

	function become(next: LinkState) {
		if (next !== "connecting") {
			const ready = waiting;
			waiting = [];
			for (const run of ready) run();
		}
		if (state === next) return;
		state = next;
		changed(next);
	}
	function open() {
		const current = new WebSocket(`${origin}/controle`, { ...connection(target), handshakeTimeout: HANDSHAKE });
		socket = current;
		let refused = false;
		let quiet: NodeJS.Timeout | undefined;
		const alive = () => {
			clearTimeout(quiet);
			quiet = setTimeout(() => current.terminate(), silence);
		};
		alive();
		current.on("ping", alive);
		current.on("unexpected-response", (request, response) => {
			refused = response.statusCode === 401;
			request.destroy();
			current.terminate();
		});
		current.on("error", () => {});
		current.on("message", (data) => {
			alive();
			const parsed = messageSchema.safeParse(decodeWire(String(data)));
			if (!parsed.success) return;
			const message = parsed.data;
			if ("hello" in message) {
				const { protocol, id, version, upgrade } = message.hello;
				about = { version, upgrade };
				own = `${id}/`;
				tries = 0;
				become(protocol === PROTOCOL ? "connected" : protocol < PROTOCOL ? "update-server" : "update-app");
				told();
			} else if ("upgrade" in message) {
				if (about) about.upgrade = message.upgrade;
				told();
			} else if ("event" in message) {
				event(message.event, message.except?.startsWith(own) ? message.except.slice(own.length) : undefined, message.data);
			} else {
				const call = pending.get(message.id);
				pending.delete(message.id);
				if ("error" in message) call?.reject(new Error(message.error));
				else call?.resolve(message.result);
			}
		});
		current.once("close", () => {
			clearTimeout(quiet);
			if (socket !== current) return;
			socket = null;
			pages.clear();
			for (const { reject } of pending.values()) reject(unanswered());
			pending.clear();
			if (closed) return;
			become(refused ? "refused" : "lost");
			timer = setTimeout(open, delays[Math.min(tries++, delays.length - 1)]);
		});
	}
	open();

	return {
		state: () => state,
		about: () => about,
		/** Also between versions that do not understand each other. Only a server that allows it hears this. */
		upgrade(version: string) {
			if (!about?.upgrade?.enabled || socket?.readyState !== WebSocket.OPEN) throw unanswered();
			socket.send(encodeWire({ upgrade: version }));
		},
		async call(channel: string, caller: Caller, args: unknown[]): Promise<unknown> {
			// The app opens its windows before the first answer.
			if (state === "connecting" && !closed) await new Promise<void>((resolve) => waiting.push(resolve));
			const using = socket;
			if (state !== "connected" || !using) throw unanswered();
			if (!pages.has(caller.id)) {
				pages.add(caller.id);
				caller.onGone(() => {
					pages.delete(caller.id);
					if (using.readyState === WebSocket.OPEN) using.send(encodeWire({ gone: caller.id }));
				});
			}
			const id = ++count;
			return new Promise((resolve, reject) => {
				pending.set(id, { resolve, reject });
				using.send(encodeWire({ id, page: caller.id, channel, language: getLanguage(), args: trimArguments(args) }));
			});
		},
		/** A video, or the media of WebRTC. */
		open: (path: string) => new WebSocket(`${origin}${path}`, { ...connection(target), handshakeTimeout: HANDSHAKE }),
		/** Tries again now, without waiting. */
		retry() {
			if (closed || socket) return;
			clearTimeout(timer);
			open();
		},
		close() {
			closed = true;
			clearTimeout(timer);
			socket?.terminate();
			become("lost");
		},
	};
}
export type Link = ReturnType<typeof createLink>;
