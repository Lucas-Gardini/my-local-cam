import { type FileHandle, open } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";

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
		response.writeHead(part ? 206 : 200, {
			...headers,
			"Content-Type": "video/mp4",
			"Accept-Ranges": "bytes",
			"Content-Length": to - from + 1,
			...(part && { "Content-Range": `bytes ${from}-${to}/${size}` }),
		});
		if (request.method === "HEAD") return void response.end();
		await pipeline(handle.createReadStream({ start: from, end: to, autoClose: false, highWaterMark: 256 * 1024 }), response);
	} catch {
		// Whoever was watching left, or the disk failed.
		response.destroy();
	} finally {
		await handle?.close().catch(() => {});
	}
}
