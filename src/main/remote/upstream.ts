import { WebSocket } from "ws";

/** What the recording server must know of each video, to never repeat a refused password. */
export interface Admission {
	/** Each answer of go2rtc. Null is the video itself. */
	heard(message: string | null): void;
	end(): void;
}
/** Null: the camera has just refused this password. */
export type Admit = (stream: string) => Promise<Admission | null>;

interface Options {
	/** `ws://` address of go2rtc. */
	bridgeUrl: string;
	stream: string;
	admit?: Admit;
	message(data: string | Buffer): void;
	/** Ended by go2rtc, not by `close`. */
	close(): void;
}

/** One video of the local go2rtc, for somebody in another device. */
export function openUpstream({ bridgeUrl, stream, admit, message, close }: Options) {
	const waiting: string[] = [];
	let socket: WebSocket | null = null;
	let admission: Admission | null = null;
	let closed = false;

	async function open() {
		if (admit) {
			admission = await admit(stream);
			if (closed) return admission?.end();
			// The words of go2rtc, so whoever is watching explains it the same way.
			if (!admission) return message(JSON.stringify({ type: "error", value: "mse: wrong user/pass" }));
		}
		const opening = new WebSocket(`${bridgeUrl}/api/ws?src=${encodeURIComponent(stream)}`);
		socket = opening;
		opening.on("open", () => {
			for (const text of waiting) opening.send(text);
		});
		opening.on("message", (data, binary) => {
			const part = binary ? (data as Buffer) : String(data);
			admission?.heard(typeof part === "string" ? part : null);
			message(part);
		});
		const lost = () => {
			if (closed) return;
			end();
			close();
		};
		opening.on("close", lost);
		opening.on("error", lost);
	}
	function end() {
		closed = true;
		admission?.end();
		socket?.terminate();
	}
	void open();
	return {
		send(text: string) {
			if (socket?.readyState === WebSocket.OPEN) socket.send(text);
			else waiting.push(text);
		},
		close: end,
	};
}
