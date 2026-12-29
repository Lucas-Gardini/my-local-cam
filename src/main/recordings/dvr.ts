import { t, type Text } from "@shared/i18n";
import { createHash } from "node:crypto";
import net from "node:net";
import type { RecordingEvent } from "@shared/recordings";
import { classifyFailure, type FailureReason } from "@shared/streamFailure";
import { parseTime, writeTime } from "./time";

/**
 * The parts of DVR-IP (XMEye) that go2rtc does not have: recordings and PTZ. It only separates the
 * frames: decoding them stays with go2rtc and the browser.
 */
export interface DvrTarget {
	host: string;
	port: number;
	username: string;
	password: string;
}
export interface RecordedFile {
	name: string;
	/** In seconds of the DVR's clock. */
	from: number;
	to: number;
	event: RecordingEvent;
}

const HEADER = 20;
const MAX_PAYLOAD = 8 * 1024 * 1024;
const LOGIN = 1000;
const KEEP_ALIVE = 1006;
const PTZ = 1400;
const PLAY = 1420;
const PLAY_CLAIM = 1424;
const PLAY_DATA = 1426;
const FILES = 1440;
const OK = [100, 150, 515];
const NOTHING_FOUND = [109, 119];
/** The list came, whole or in part. */
const FOUND = [...OK, 110, 111];
const NO_PERMISSION = 107;
const PAGE = 64;
const MAX_PAGES = 60;

const messages: Partial<Record<FailureReason, Text>> = {
	authentication: "O DVR recusou o usuário ou a senha.",
	timeout: "O DVR demorou demais para responder.",
	unavailable: "O DVR não respondeu.",
};
export class DvrError extends Error {
	constructor(
		readonly reason: FailureReason,
		message = t(messages[reason] ?? "O DVR enviou uma resposta que o app não entende."),
	) {
		super(message);
	}
}
type Reply = Record<string, unknown> & { Ret?: number };
function refusal(reply: Reply): DvrError {
	const reason = classifyFailure(JSON.stringify({ Ret: reply.Ret }));
	if (reason === "authentication") return new DvrError(reason);
	return new DvrError(
		"unknown",
		reply.Ret === NO_PERMISSION
			? t("Este usuário não tem permissão para isso no DVR.")
			: t("O DVR não aceitou o pedido (código {0}).", Number(reply.Ret)),
	);
}

const LETTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export function sofiaHash(password: string): string {
	const digest = createHash("md5").update(password).digest();
	return Array.from({ length: 8 }, (_, index) => LETTERS[(digest[index * 2] + digest[index * 2 + 1]) % 62]).join("");
}

export function packet(session: number, sequence: number, id: number, payload: Uint8Array): Buffer {
	const head = Buffer.alloc(HEADER);
	head[0] = 255;
	head.writeUInt32LE(session, 4);
	head.writeUInt32LE(sequence >>> 0, 8);
	head.writeUInt16LE(id, 14);
	head.writeUInt32LE(payload.length, 16);
	return Buffer.concat([head, payload]);
}
export interface Packet {
	session: number;
	id: number;
	payload: Buffer;
}
export class PacketReader {
	private rest: Buffer = Buffer.alloc(0);
	feed(chunk: Buffer): Packet[] {
		this.rest = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
		const packets: Packet[] = [];
		for (;;) {
			if (this.rest.length && this.rest[0] !== 255) throw new DvrError("unknown");
			if (this.rest.length < HEADER) return packets;
			const size = this.rest.readUInt32LE(16);
			if (size > MAX_PAYLOAD) throw new DvrError("unknown");
			if (this.rest.length < HEADER + size) return packets;
			packets.push({
				session: this.rest.readUInt32LE(4),
				id: this.rest.readUInt16LE(14),
				payload: this.rest.subarray(HEADER, HEADER + size),
			});
			this.rest = this.rest.subarray(HEADER + size);
		}
	}
}

export interface Frame {
	/** A `key` frame opens by itself; a `delta` needs the ones before it. */
	kind: "key" | "delta" | "audio" | "other";
	/** Exactly as it came, with its own header. */
	data: Buffer;
	fps?: number;
	at?: number;
}
/** The date is packed in 32 bits. Null if the DVR filled it with something else. */
function readStamp(value: number): number | undefined {
	const [year, month, day, hour, minute, second] = [
		(value >>> 26) + 2000,
		(value >>> 22) & 15,
		(value >>> 17) & 31,
		(value >>> 12) & 31,
		(value >>> 6) & 63,
		value & 63,
	];
	if (!month || month > 12 || !day || hour > 23 || minute > 59 || second > 59) return undefined;
	return Date.UTC(year, month - 1, day, hour, minute, second) / 1000;
}
export class FrameReader {
	private rest: Buffer = Buffer.alloc(0);
	feed(chunk: Buffer): Frame[] {
		this.rest = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
		const frames: Frame[] = [];
		for (;;) {
			const { rest } = this;
			if (rest.length >= 3 && rest.readUIntBE(0, 3) !== 1) throw new DvrError("unknown");
			if (rest.length < 8) return frames;
			const type = rest[3];
			const key = type === 0xfc || type === 0xfe;
			if (key && rest.length < 16) return frames;
			if (!key && ![0xfd, 0xfa, 0xf9].includes(type)) throw new DvrError("unknown");
			const size = key ? rest.readUInt32LE(12) + 16 : (type === 0xfd ? rest.readUInt32LE(4) : rest.readUInt16LE(6)) + 8;
			if (size > MAX_PAYLOAD) throw new DvrError("unknown");
			if (rest.length < size) return frames;
			const data = rest.subarray(0, size);
			this.rest = rest.subarray(size);
			if (key) frames.push({ kind: "key", data, fps: data[5], at: readStamp(data.readUInt32LE(8)) });
			else frames.push({ kind: type === 0xfd ? "delta" : type === 0xfa ? "audio" : "other", data });
		}
	}
}

export interface PlaybackEvents {
	data(payload: Buffer): void;
	/** Without an error, the file ended. */
	end(error?: DvrError): void;
}

export class DvrConnection {
	private readonly packets = new PacketReader();
	private session = 0;
	private sequence = 0;
	private waiting: { resolve(reply: Reply): void; reject(error: DvrError): void } | null = null;
	private playing: PlaybackEvents | null = null;
	private failure: DvrError | null = null;
	private alive?: NodeJS.Timeout;

	constructor(
		private readonly socket: net.Socket,
		private readonly timeout: number,
	) {
		socket.on("data", (chunk) => {
			try {
				for (const received of this.packets.feed(chunk)) this.receive(received);
			} catch (error) {
				this.fail(error instanceof DvrError ? error : new DvrError("unknown"));
			}
		});
		socket.on("error", (error) => this.fail(new DvrError(classifyFailure(error.message))));
		socket.on("close", () => this.fail(new DvrError("unavailable")));
	}

	private fail(error: DvrError) {
		if (this.failure) return;
		this.failure = error;
		clearInterval(this.alive);
		this.socket.destroy();
		this.waiting?.reject(error);
		this.waiting = null;
		this.finish(error);
	}
	private finish(error?: DvrError) {
		const { playing } = this;
		this.playing = null;
		playing?.end(error);
	}

	private receive({ session, id, payload }: Packet) {
		if (id === KEEP_ALIVE + 1) return;
		if (id !== PLAY_DATA && payload[0] === 0x7b) {
			let reply: Reply;
			try {
				reply = JSON.parse(payload.toString("utf8").replace(/[\n\0]+$/, "")) as Reply;
			} catch {
				throw new DvrError("unknown");
			}
			if (this.waiting) {
				this.session = session || this.session;
				this.waiting.resolve(reply);
				this.waiting = null;
			} else if (this.playing && !OK.includes(Number(reply.Ret))) this.finish(refusal(reply));
			return;
		}
		if (payload.length) this.playing?.data(payload);
		else this.finish();
	}

	private write(id: number, name: string, body: object) {
		const session = `0x${this.session.toString(16).toUpperCase().padStart(8, "0")}`;
		const text = `${JSON.stringify({ Name: name, SessionID: session, ...body })}\n\0`;
		this.socket.write(packet(this.session, this.sequence++, id, Buffer.from(text)));
	}
	private request(id: number, name: string, body: object): Promise<Reply> {
		if (this.failure) return Promise.reject(this.failure);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => this.fail(new DvrError("timeout")), this.timeout);
			this.waiting = {
				resolve(reply) {
					clearTimeout(timer);
					resolve(reply);
				},
				reject(error) {
					clearTimeout(timer);
					reject(error);
				},
			};
			this.write(id, name, body);
		});
	}

	async login({ username, password }: DvrTarget): Promise<void> {
		const reply = await this.request(LOGIN, "Login", {
			EncryptType: "MD5",
			LoginType: "DVRIP-Web",
			PassWord: sofiaHash(password),
			UserName: username,
		});
		if (!OK.includes(Number(reply.Ret))) {
			this.close();
			throw refusal(reply);
		}
		this.session = Number(reply.SessionID) || this.session;
		const every = Math.min(60, Math.max(5, Number(reply.AliveInterval) || 20));
		this.alive = setInterval(() => this.write(KEEP_ALIVE, "KeepAlive", {}), every * 1000);
	}

	async files(channel: number, from: number, to: number): Promise<RecordedFile[]> {
		const found = new Map<string, RecordedFile>();
		let begin = writeTime(from);
		for (let page = 0; page < MAX_PAGES; page++) {
			const reply = await this.request(FILES, "OPFileQuery", {
				OPFileQuery: {
					BeginTime: begin,
					EndTime: writeTime(to),
					Channel: channel,
					DriverTypeMask: "0x0000FFFF",
					Event: "*",
					StreamType: "0x00000000",
					Type: "h264",
				},
			});
			if (NOTHING_FOUND.includes(Number(reply.Ret))) break;
			if (!FOUND.includes(Number(reply.Ret))) throw refusal(reply);
			const list = Array.isArray(reply.OPFileQuery) ? reply.OPFileQuery : [];
			const before = found.size;
			for (const item of list) {
				const file = readFile(item);
				if (file) found.set(file.name, file);
			}
			const last = [...found.values()].at(-1);
			if (list.length < PAGE || found.size === before || !last) break;
			begin = writeTime(last.from);
		}
		return [...found.values()].sort((a, b) => a.from - b.from);
	}

	/** The camera turns from the start until the same command comes again as a stop. */
	async ptz(channel: number, command: string, step: number, start: boolean): Promise<void> {
		const reply = await this.request(PTZ, "OPPTZControl", {
			OPPTZControl: {
				Command: command,
				Parameter: {
					AUX: { Number: 0, Status: "On" },
					Channel: channel,
					MenuOpts: "Enter",
					POINT: { bottom: 0, left: 0, right: 0, top: 0 },
					Pattern: "SetBegin",
					Preset: start ? 65535 : -1,
					Step: step,
					Tour: 0,
				},
			},
		});
		if (!OK.includes(Number(reply.Ret))) throw refusal(reply);
	}

	/** `fast` sends as quickly as the network allows; otherwise the DVR keeps the pace of the video. */
	async play(file: RecordedFile, from: number, fast: boolean, events: PlaybackEvents): Promise<void> {
		const ask = (Action: string) => ({
			OPPlayBack: {
				Action,
				Parameter: { FileName: file.name, PlayMode: "ByName", StreamType: 0, TransMode: "TCP", Value: 0 },
				StartTime: writeTime(from),
				EndTime: writeTime(file.to),
			},
		});
		const reply = await this.request(PLAY_CLAIM, "OPPlayBack", ask("Claim"));
		if (!OK.includes(Number(reply.Ret))) throw refusal(reply);
		this.playing = events;
		this.write(PLAY, "OPPlayBack", ask(fast ? "DownloadStart" : "Start"));
	}

	pause() {
		this.socket.pause();
	}
	resume() {
		this.socket.resume();
	}
	close() {
		this.playing = null;
		this.failure ??= new DvrError("unavailable");
		clearInterval(this.alive);
		this.waiting?.reject(this.failure);
		this.waiting = null;
		this.socket.destroy();
	}
}

/** Everything in the list came from the network. */
function readFile(item: unknown): RecordedFile | null {
	const { FileName, BeginTime, EndTime } = (item ?? {}) as Record<string, unknown>;
	if (typeof FileName !== "string" || typeof BeginTime !== "string" || typeof EndTime !== "string") return null;
	try {
		const from = parseTime(BeginTime);
		const to = parseTime(EndTime);
		if (to <= from || to - from > 86_400) return null;
		const mark = /\[([A-Z])\]/.exec(FileName)?.[1];
		return { name: FileName, from, to, event: mark === "M" ? "motion" : mark === "A" ? "alarm" : "continuous" };
	} catch {
		return null;
	}
}

/** Opens and logs in, once. A refused password is never tried again here. */
export async function connectDvr(target: DvrTarget, { timeout = 6000 } = {}): Promise<DvrConnection> {
	const socket = net.connect({ host: target.host, port: target.port });
	const connection = new DvrConnection(socket, timeout);
	await connection.login(target);
	return connection;
}

export async function listFiles(target: DvrTarget, channel: number, from: number, to: number): Promise<RecordedFile[]> {
	const connection = await connectDvr(target);
	try {
		return await connection.files(channel, from, to);
	} finally {
		connection.close();
	}
}
