import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Talk } from "../../main/remote/control";
import type { SharedCamera } from "../../main/remote/server";
import type { Admit } from "../../main/remote/upstream";

/** Bytes a second of G.711, one for each sample. */
const RATE = 8000;
/** What may arrive at once after a pause of the network. More than this would only make the voice late. */
const BURST = RATE / 2;
/** The phone sends 25 parts a second while the button is held, so a silence is a lost connection. */
export const LIMITS = { speech: 2 * 60_000, silence: 3000 };
const PATIENCE = 10_000;

/** A WAV in A-law that never ends: what go2rtc accepts as a live source. */
export function soundHeader() {
	const header = Buffer.alloc(44);
	header.write("RIFF", 0);
	header.writeUInt32LE(0xffffffff, 4);
	header.write("WAVEfmt ", 8);
	header.writeUInt32LE(16, 16);
	header.writeUInt16LE(6, 20);
	header.writeUInt16LE(1, 22);
	header.writeUInt32LE(RATE, 24);
	header.writeUInt32LE(RATE, 28);
	header.writeUInt16LE(1, 32);
	header.writeUInt16LE(8, 34);
	header.write("data", 36);
	header.writeUInt32LE(0xffffffff, 40);
	return header;
}

interface Dependencies {
	/** Where the sound goes, and the stream that can be asked about it, if there is one. Null: this camera never speaks. */
	target(cameraId: string): { source: string; stream?: string } | null;
	/** Registers a stream only for the voice. */
	openExtra(source: string): Promise<string>;
	closeExtra(name: string): Promise<void>;
	/** `http://` address of go2rtc. */
	bridgeUrl(): string;
	admit: Admit;
	/** In milliseconds: how long a speech may last, and how long without any sound. */
	limits?: { speech: number; silence: number };
}

/**
 * The voice of a phone in the loudspeaker of a camera. go2rtc comes to get the sound in an address of this computer,
 * with a random key, which exists only while somebody speaks. The voice has a stream and a connection of its own:
 * go2rtc ends what plays in a stream whenever somebody stops watching it.
 */
export function createTalk({ target, openExtra, closeExtra, bridgeUrl, admit, limits = LIMITS }: Dependencies): Talk & { close(): void } {
	const speaking = new Map<string, () => void>();
	/** The cameras in use, until the last one is really gone, and who waits for that: only one. */
	const places = new Map<string, { next: (() => void) | null }>();

	const ask = (query: Record<string, string>, method = "GET") =>
		fetch(`${bridgeUrl()}/api/streams?${new URLSearchParams(query)}`, { method, redirect: "error", signal: AbortSignal.timeout(PATIENCE) });
	/** It does not open the loudspeaker, and the answer says why the camera refused. */
	async function accepts(name: string) {
		const response = await ask({ src: name, microphone: "PCMA" });
		return { ok: response.ok, detail: await response.text() };
	}

	async function check({ id, lowStreamName }: SharedCamera, wanted = () => true) {
		const found = target(id);
		if (!found) return false;
		const admission = await admit(lowStreamName);
		if (!admission) return false;
		let extra: string | null = null;
		try {
			if (!wanted()) return undefined;
			const { ok, detail } = await accepts(found.stream ?? (extra = await openExtra(found.source)));
			admission.heard(ok ? null : JSON.stringify({ type: "error", value: detail }));
			return ok;
		} finally {
			admission.end();
			if (extra) await closeExtra(extra);
		}
	}

	function start({ id, lowStreamName }: SharedCamera, heard: Parameters<Talk["start"]>[1]) {
		if (speaking.has(id)) return null;
		const key = `/${randomBytes(32).toString("base64url")}`;
		let over = false;
		let playing = false;
		let response: ServerResponse | null = null;
		let limit: NodeJS.Timeout | undefined;
		let silence: NodeJS.Timeout | undefined;
		let allowance = BURST;
		let last = 0;

		let source: Server | null = null;
		const deliver = (request: IncomingMessage, answer: ServerResponse) => {
			if (over || response || request.method !== "GET" || request.url !== key) return void answer.writeHead(404).end();
			response = answer;
			answer.on("error", () => {});
			answer.on("close", () => finish("failed"));
			answer.writeHead(200, { "Content-Type": "audio/wav", "Cache-Control": "no-store" });
			answer.write(soundHeader());
		};
		let stream: string | null = null;

		async function begin() {
			const admission = await admit(lowStreamName);
			if (!admission) return finish("failed");
			try {
				if (over) return;
				const found = target(id);
				if (!found) return finish("failed");
				stream = await openExtra(found.source);
				if (over) return;
				source = createServer(deliver).on("error", () => {});
				source.listen(0, "127.0.0.1");
				await once(source, "listening");
				const { port } = source.address() as AddressInfo;
				const answer = await ask({ dst: stream, src: `http://127.0.0.1:${port}${key}` }, "POST");
				await answer.body?.cancel();
				if (!answer.ok) {
					// This answer hides the cause, and a refused password must close the line for everybody.
					const { ok, detail } = await accepts(stream);
					if (!ok) admission.heard(JSON.stringify({ type: "error", value: detail }));
					return finish("failed");
				}
				admission.heard(null);
			} finally {
				admission.end();
			}
			if (over) return;
			playing = true;
			last = Date.now();
			limit = setTimeout(() => finish("limit"), limits.speech);
			silence = setTimeout(() => finish("ended"), limits.silence);
			heard.open();
		}
		/** Absent until the one before is gone: nothing was opened yet. */
		let work: Promise<void> | undefined;
		const enter = () => void (work = begin().catch(() => finish("failed")));

		async function leave() {
			await work;
			if (stream) {
				// Asking to play nothing is what stops it. go2rtc closes the connection with the camera one second later.
				if (response) await ask({ dst: stream, src: "" }, "POST").then((answer) => answer.body?.cancel()).catch(() => {});
				response?.destroy();
				await closeExtra(stream);
			}
			source?.close();
			source?.closeAllConnections();
		}
		function finish(state: "ended" | "limit" | "failed") {
			if (over) return;
			over = true;
			clearTimeout(limit);
			clearTimeout(silence);
			speaking.delete(id);
			// Before it was playing, the source ends at once. Later, go2rtc must stop it first.
			if (!playing) response?.destroy();
			const place = places.get(id);
			if (place?.next === enter) place.next = null;
			else
				void leave()
					.catch(() => {})
					.then(() => {
						const next = place?.next;
						if (!place || !next) return void places.delete(id);
						place.next = null;
						next();
					});
			heard.ended(state);
		}
		const end = () => finish("ended");
		speaking.set(id, end);
		const taken = places.get(id);
		if (taken) taken.next = enter;
		else {
			places.set(id, { next: null });
			enter();
		}
		return {
			end,
			/** Before the camera listens it is thrown away: it would be heard late. */
			sound(part: Buffer) {
				if (!playing || over || !response) return;
				silence?.refresh();
				const now = Date.now();
				allowance = Math.min(BURST, allowance + ((now - last) * RATE) / 1000);
				last = now;
				if (part.length > allowance || response.writableLength > BURST) return;
				allowance -= part.length;
				response.write(part);
			},
		};
	}
	return {
		check,
		start,
		close() {
			for (const end of [...speaking.values()]) end();
		},
	};
}
