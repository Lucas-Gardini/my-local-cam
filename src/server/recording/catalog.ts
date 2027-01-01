import { appendFile, mkdir, readdir, readFile, rmdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Init } from "./fragments";
import { describeFile, isRecording, openSegment, recoverSegment, type SavedFile, type SegmentFile, startOf } from "./segmentFile";

export interface Segment extends SavedFile {
	camera: string;
	day: string;
}
export interface OpenSegment extends SegmentFile {
	readonly camera: string;
	readonly day: string;
}

export const INDEX = "indice.jsonl";
const DAY = /^\d{4}-\d\d-\d\d$/;
const lineSchema = z.object({
	file: z.string(),
	from: z.number(),
	to: z.number(),
	size: z.number().nonnegative(),
	video: z.string().nullable(),
	audio: z.string().nullable(),
});

/** In the time zone of the server, which is the one shown to everybody. */
export function dayOf(at: number): string {
	const date = new Date(at);
	const two = (value: number) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const ignore = (...codes: string[]) => (error: NodeJS.ErrnoException) => {
	if (!codes.includes(error.code ?? "")) throw error;
};

async function readIndex(folder: string): Promise<{ lines: Map<string, SavedFile>; damaged: boolean }> {
	const text = await readFile(path.join(folder, INDEX), "utf8").catch(() => "");
	const lines = new Map<string, SavedFile>();
	let damaged = text.length > 0 && !text.endsWith("\n");
	for (const line of text.split("\n")) {
		if (!line) continue;
		try {
			const entry = lineSchema.parse(JSON.parse(line));
			lines.set(entry.file, entry);
		} catch {
			damaged = true;
		}
	}
	return { lines, damaged };
}

/** The files are the truth, and the index only spares opening each of them. */
async function readDay(folder: string): Promise<SavedFile[]> {
	const names = await readdir(folder);
	const { lines, damaged } = await readIndex(folder);
	const found: SavedFile[] = [];
	const missing: SavedFile[] = [];
	for (const name of names) {
		const from = startOf(name);
		if (from === null) continue;
		const file = path.join(folder, name);
		if (isRecording(name)) {
			// One bad file must not keep the whole disk out of use.
			const saved = await recoverSegment(file).catch(() => null);
			if (saved) missing.push(saved);
			continue;
		}
		const known = lines.get(name);
		if (known) {
			found.push(known);
			continue;
		}
		const described = await describeFile(file).catch(() => null);
		if (!described) continue;
		const { seconds, video, audio } = described;
		missing.push({ file: name, from, to: from + Math.round(seconds * 1000), size: (await stat(file)).size, video, audio });
	}
	if (missing.length)
		await appendFile(path.join(folder, INDEX), (damaged ? "\n" : "") + missing.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
	return [...found, ...missing];
}

/** What is recorded in one disk. `root` is the folder MyLocalCam of the disk. */
export async function openCatalog(root: string) {
	const cameras = new Map<string, Segment[]>();
	let bytes = 0;

	function insert(segment: Segment) {
		const list = cameras.get(segment.camera) ?? [];
		cameras.set(segment.camera, list);
		let at = list.length;
		while (at > 0 && list[at - 1].from > segment.from) at--;
		list.splice(at, 0, segment);
		bytes += segment.size;
	}
	const folderOf = ({ camera, day }: { camera: string; day: string }) => path.join(root, camera, day);

	for (const camera of await readdir(root, { withFileTypes: true })) {
		if (!camera.isDirectory()) continue;
		const days = await readdir(path.join(root, camera.name), { withFileTypes: true });
		for (const day of days)
			if (day.isDirectory() && DAY.test(day.name))
				for (const saved of await readDay(path.join(root, camera.name, day.name)))
					insert({ ...saved, camera: camera.name, day: day.name });
	}

	return {
		cameras: () => [...cameras.keys()],
		/** In order. A period brings every file that touches it. */
		list: (camera: string, from = 0, to = Number.POSITIVE_INFINITY) =>
			(cameras.get(camera) ?? []).filter((segment) => segment.to > from && segment.from < to),
		all: () => [...cameras.values()].flat(),
		used: () => bytes,
		path: (segment: Segment) => path.join(folderOf(segment), segment.file),

		/** One folder at a time: if the disk is gone, `root` must not be created in its place. */
		async open(camera: string, from: number, init: Init): Promise<OpenSegment> {
			const day = dayOf(from);
			await mkdir(path.join(root, camera)).catch(ignore("EEXIST"));
			await mkdir(path.join(root, camera, day)).catch(ignore("EEXIST"));
			return Object.assign(await openSegment(path.join(root, camera, day), from, init), { camera, day });
		},
		async close(segment: OpenSegment): Promise<Segment | null> {
			const saved = await segment.finish();
			if (!saved) return null;
			const entry = { ...saved, camera: segment.camera, day: segment.day };
			insert(entry);
			// The video is already safe: without this line it is only found by opening the file.
			await appendFile(path.join(folderOf(entry), INDEX), `${JSON.stringify(saved)}\n`).catch(() => {});
			return entry;
		},
		async remove(segment: Segment): Promise<void> {
			const list = cameras.get(segment.camera) ?? [];
			await unlink(path.join(folderOf(segment), segment.file)).catch(ignore("ENOENT"));
			const at = list.indexOf(segment);
			if (at < 0) return;
			list.splice(at, 1);
			bytes -= segment.size;
			if (!list.length) cameras.delete(segment.camera);
			if (list.some(({ day }) => day === segment.day)) return;
			const folder = folderOf(segment);
			const names = await readdir(folder).catch(() => []);
			if (names.every((name) => name === INDEX)) {
				await unlink(path.join(folder, INDEX)).catch(() => {});
				await rmdir(folder).catch(() => {});
				await rmdir(path.dirname(folder)).catch(() => {});
			}
		},
	};
}
export type Catalog = Awaited<ReturnType<typeof openCatalog>>;
