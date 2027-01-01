import { type FileHandle, open } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { APPLE_TAG, FORMAT_TAG, OLD_TAG, TO_FORMAT } from "../clips/mp4";

const HEADER = 8;
const TAG = Buffer.from(APPLE_TAG, "latin1");

/** Where a file from before 0.47.3 has the H.265 tag that Apple refuses. Reads only the headers on the way. */
async function findOldTag(handle: FileHandle, from: number, to: number, depth = 0): Promise<number | null> {
	const head = Buffer.alloc(HEADER);
	for (let at = from; at + HEADER <= to; ) {
		await handle.read(head, 0, HEADER, at);
		const size = head.readUInt32BE(0);
		if (size < HEADER || at + size > to) return null;
		if (head.toString("latin1", 4) === TO_FORMAT[depth]) {
			if (depth < TO_FORMAT.length - 1) {
				const found = await findOldTag(handle, at + HEADER, at + size, depth + 1);
				if (found !== null) return found;
			} else if (size >= FORMAT_TAG + TAG.length) {
				await handle.read(head, 0, TAG.length, at + FORMAT_TAG);
				if (head.toString("latin1", 0, TAG.length) === OLD_TAG) return at + FORMAT_TAG;
			}
		}
		at += size;
	}
	return null;
}
/** Puts the new tag on the way out, even when a part begins or ends in the middle of it. */
const replaceTag = (tag: number, from: number) =>
	async function* (source: AsyncIterable<Buffer>) {
		let at = from;
		for await (const chunk of source) {
			for (let index = 0; index < TAG.length; index++) {
				const place = tag + index - at;
				if (place >= 0 && place < chunk.length) chunk[place] = TAG[index];
			}
			at += chunk.length;
			yield chunk;
		}
	};

/** Null when it asks for nothing that exists. */
function partOf(range: string | undefined, size: number): { from: number; to: number } | null | undefined {
	const match = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
	if (!match || (!match[1] && !match[2])) return undefined;
	const [first, last] = [match[1], match[2]];
	const from = first ? Number(first) : Math.max(0, size - Number(last));
	const to = first && last ? Math.min(Number(last), size - 1) : size - 1;
	return from <= to && from < size ? { from, to } : null;
}

/** An MP4 file, whole or by the parts that a `<video>` asks for to move through it. */
export async function sendFile(request: IncomingMessage, response: ServerResponse, file: string, headers: Record<string, string> = {}): Promise<void> {
	let handle: FileHandle | null = null;
	try {
		handle = await open(file, "r").catch(() => null);
		// Deleted to make room, or in a disk that is gone.
		if (!handle) return void response.writeHead(404, headers).end();
		const { size } = await handle.stat();
		const part = partOf(request.headers.range, size);
		if (part === null) return void response.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` }).end();
		const { from, to } = part ?? { from: 0, to: size - 1 };
		const tag = request.method === "HEAD" ? null : await findOldTag(handle, 0, size);
		response.writeHead(part ? 206 : 200, {
			...headers,
			"Content-Type": "video/mp4",
			"Accept-Ranges": "bytes",
			"Content-Length": to - from + 1,
			...(part && { "Content-Range": `bytes ${from}-${to}/${size}` }),
		});
		if (request.method === "HEAD") return void response.end();
		const video = handle.createReadStream({ start: from, end: to, autoClose: false, highWaterMark: 256 * 1024 });
		if (tag === null || tag > to || tag + TAG.length <= from) await pipeline(video, response);
		else await pipeline(video, replaceTag(tag, from), response);
	} catch {
		// Whoever was watching left, or the disk failed.
		response.destroy();
	} finally {
		await handle?.close().catch(() => {});
	}
}
