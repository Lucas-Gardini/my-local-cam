import { type FileHandle, open, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { Mp4Index, readDuration, readTracks, useAppleTag } from "../../main/clips/mp4";
import type { Fragment, Init } from "./fragments";

export interface SavedFile {
	file: string;
	/** Milliseconds since 1970. */
	from: number;
	to: number;
	size: number;
	video: string | null;
	audio: string | null;
}
export interface SegmentFile {
	readonly file: string;
	readonly from: number;
	size(): number;
	write(fragments: Fragment[]): Promise<void>;
	/** Sends to the disk what the system still holds in memory. */
	sync(): Promise<void>;
	/** Null when there was no frame, and then no file is left either. */
	finish(): Promise<SavedFile | null>;
	/** Leaves the file as it is, to be recovered later. */
	abandon(): Promise<void>;
}

const RECORDING = ".gravando.mp4";
const HEADER = 8;
const READ = 1024 * 1024;
const MAX_INDEX = 64 * 1024 * 1024;

const stamp = (at: number) => new Date(at).toISOString().replace(/[-:.]/g, "");
const NAME = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z(?:-\d+)?(?:\.gravando)?\.mp4$/;
/** When the file starts, from its name. Null for files of someone else. */
export function startOf(name: string): number | null {
	const parts = NAME.exec(name)?.slice(1).map(Number);
	if (!parts) return null;
	const [year, month, day, hour, minute, second, thousandth] = parts;
	return Date.UTC(year, month - 1, day, hour, minute, second, thousandth);
}
export const isRecording = (name: string) => name.endsWith(RECORDING);

/** The name of a new file lives in its folder. Never blocks the service, even on a disk that hangs. */
async function syncFolder(folder: string): Promise<void> {
	if (process.platform === "win32") return;
	const handle = await open(folder, "r");
	await handle.sync().finally(() => handle.close());
}
const exists = (file: string) => stat(file).then(() => true, () => false);

async function createFile(folder: string, from: number): Promise<[FileHandle, string]> {
	// The clock goes back when the network corrects it.
	for (let copy = 1; copy <= 1000; copy++) {
		const name = `${stamp(from)}${copy > 1 ? `-${copy}` : ""}`;
		if (await exists(path.join(folder, `${name}.mp4`))) continue;
		try {
			return [await open(path.join(folder, name + RECORDING), "wx", 0o640), name];
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
	}
	throw new Error("Há arquivos demais com o mesmo horário.");
}

/**
 * While it grows, the file is in fragments, which play even if cut short. At the end it gets one ordinary
 * index, and a single header turns all the fragments into plain data. Nothing is written twice.
 */
async function close(handle: FileHandle, index: Mp4Index, from: number, folder: string, name: string, tracks: Pick<Init, "video" | "audio">): Promise<SavedFile> {
	const { length, index: moov, hide, seconds } = index.finish();
	await handle.truncate(length);
	await handle.write(moov, 0, moov.length, length);
	// If the power fails between the two, the fragments still rule.
	await handle.datasync();
	const header = Buffer.alloc(HEADER);
	header.writeUInt32BE(length - hide[0], 0);
	header.write("mdat", 4, "latin1");
	await handle.write(header, 0, HEADER, hide[0]);
	await handle.datasync();
	await handle.close();
	const file = `${name}.mp4`;
	await rename(path.join(folder, name + RECORDING), path.join(folder, file));
	await syncFolder(folder);
	return { file, from, to: from + Math.round(seconds * 1000), size: length + moov.length, video: tracks.video, audio: tracks.audio };
}

export async function openSegment(folder: string, from: number, init: Init): Promise<SegmentFile> {
	const [handle, name] = await createFile(folder, from);
	const index = new Mp4Index();
	let length = 0;
	const append = async (data: Buffer) => {
		index.feed(data);
		for (let at = 0; at < data.length; ) at += (await handle.write(data, at, data.length - at, length + at)).bytesWritten;
		length += data.length;
	};
	try {
		await append(init.data);
		await syncFolder(folder);
	} catch (error) {
		await handle.close().catch(() => {});
		throw error;
	}
	return {
		file: name + RECORDING,
		from,
		size: () => length,
		write: (fragments) => (fragments.length ? append(Buffer.concat(fragments.map(({ data }) => data))) : Promise.resolve()),
		sync: () => handle.datasync(),
		async finish() {
			if (index.samples) return close(handle, index, from, folder, name, init);
			await handle.close();
			await unlink(path.join(folder, name + RECORDING));
			return null;
		},
		abandon: () => handle.close(),
	};
}

interface TopBox {
	type: string;
	at: number;
	size: number;
}
async function* topBoxes(handle: FileHandle, length: number): AsyncGenerator<TopBox> {
	const header = Buffer.alloc(HEADER);
	for (let at = 0; at + HEADER <= length; ) {
		await handle.read(header, 0, HEADER, at);
		const size = header.readUInt32BE(0);
		if (size < HEADER || at + size > length) return;
		yield { type: header.toString("latin1", 4, 8), at, size };
		at += size;
	}
}
/** Of a finished file, from its index. Null if it was not finished. */
export async function describeFile(file: string): Promise<{ seconds: number; video: string | null; audio: string | null } | null> {
	const handle = await open(file, "r");
	try {
		const { size } = await handle.stat();
		const found: TopBox[] = [];
		for await (const box of topBoxes(handle, size)) {
			found.push(box);
			if (box.type === "moof" || found.length > 4) return null;
		}
		const [data, last] = found.slice(-2);
		if (last?.type !== "moov" || data?.type !== "mdat" || last.size > MAX_INDEX) return null;
		const moov = Buffer.alloc(last.size);
		await handle.read(moov, 0, last.size, last.at);
		const tracks = readTracks(moov);
		return {
			seconds: readDuration(moov),
			video: tracks.find(({ video }) => video)?.codec ?? null,
			audio: tracks.find(({ video }) => !video)?.codec ?? null,
		};
	} catch {
		return null;
	} finally {
		await handle.close();
	}
}

/** Finishes a file that a power failure or a crash left open. Null when nothing in it could be shown. */
export async function recoverSegment(file: string): Promise<SavedFile | null> {
	const folder = path.dirname(file);
	const name = path.basename(file).slice(0, -RECORDING.length);
	const from = startOf(path.basename(file)) ?? 0;
	// Everything was done but the change of name.
	const complete = await describeFile(file);
	if (complete) {
		const { size } = await stat(file);
		await rename(file, path.join(folder, `${name}.mp4`));
		const { seconds, video, audio } = complete;
		return { file: `${name}.mp4`, from, to: from + Math.round(seconds * 1000), size, video, audio };
	}
	const handle = await open(file, "r+");
	const index = new Mp4Index();
	let moov: Buffer | null = null;
	let unread = false;
	try {
		const { size } = await handle.stat();
		// Only up to the last frame: after it there may be the start of an index, or garbage.
		let end = 0;
		for await (const box of topBoxes(handle, size)) {
			if (box.type === "moov") {
				if (moov || box.size > MAX_INDEX) break;
				moov = Buffer.alloc(box.size);
				await handle.read(moov, 0, box.size, box.at);
			} else if (!["ftyp", "moof", "mdat"].includes(box.type)) break;
			end = box.at + box.size;
		}
		const chunk = Buffer.alloc(READ);
		for (let at = 0; at < end; ) {
			const { bytesRead } = await handle.read(chunk, 0, Math.min(READ, end - at), at);
			if (!bytesRead) break;
			index.feed(chunk.subarray(0, bytesRead));
			at += bytesRead;
		}
	} catch (error) {
		// What was understood until here is still good.
		unread = (error as NodeJS.ErrnoException).code !== undefined;
	}
	if (!moov || !index.samples) {
		await handle.close();
		// Whoever could not read it cannot say that it is empty.
		if (unread) return null;
		await unlink(file);
		return null;
	}
	// The index that closes the file already has this tag.
	const tracks = readTracks(useAppleTag(moov));
	return close(handle, index, from, folder, name, {
		video: tracks.find(({ video }) => video)?.codec ?? null,
		audio: tracks.find(({ video }) => !video)?.codec ?? null,
	});
}
