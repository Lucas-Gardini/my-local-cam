import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";

export const FLUSH_EVERY = 5 * 60_000;
const MAX_FILE = 256 * 1024;
const MAX_LINE = 500;
/** Different messages kept between two writes. */
const MAX_WAITING = 200;
const CURRENT = "registro.log";
const PREVIOUS = "registro-anterior.log";

interface Dependencies {
	folder: string;
	/** Asked for every message, since the cameras change. */
	clean(): (text: string) => string;
	now?(): Date;
	maxFile?: number;
}

const two = (value: number) => String(value).padStart(2, "0");
const stamp = (date: Date) =>
	`${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
/** The same failure repeats with another time and another number of attempts. */
const essence = (text: string) => text.replace(/\d+/g, "#");

/** Two small files. The messages wait in memory and repeated ones become a count, to spare the disk. */
export function createErrorLog({ folder, clean, now = () => new Date(), maxFile = MAX_FILE }: Dependencies) {
	const waiting = new Map<string, { at: string; text: string; times: number }>();
	let dropped = 0;
	const file = (name: string) => path.join(folder, name);
	const size = (name: string) => {
		try {
			return statSync(file(name)).size;
		} catch {
			return 0;
		}
	};

	function flush() {
		if (!waiting.size && !dropped) return;
		const lines = [...waiting.values()].map(
			({ at, text, times }) => `${at} ${text}${times > 1 ? ` (${times} vezes)` : ""}`,
		);
		if (dropped) lines.push(`${stamp(now())} [registro] ${dropped} mensagens a mais não foram guardadas`);
		waiting.clear();
		dropped = 0;
		try {
			mkdirSync(folder, { recursive: true });
			if (size(CURRENT) >= maxFile) renameSync(file(CURRENT), file(PREVIOUS));
			appendFileSync(file(CURRENT), `${lines.join("\n")}\n`);
		} catch {
			// Without disk there is nowhere to tell.
		}
	}

	return {
		add(area: string, message: string) {
			const line = message.replace(/\s+/g, " ").trim();
			if (!line) return;
			// Cleaned before it is cut, or half of a password could escape.
			const text = `[${area}] ${clean()(line.slice(0, 20_000)).slice(0, MAX_LINE)}`;
			const key = essence(text);
			const same = waiting.get(key);
			if (same) same.times++;
			else if (waiting.size < MAX_WAITING) waiting.set(key, { at: stamp(now()), text, times: 1 });
			else dropped++;
		},
		flush,
		size: () => size(CURRENT) + size(PREVIOUS),
		lines(): string[] {
			flush();
			return [PREVIOUS, CURRENT].flatMap((name) => {
				try {
					return readFileSync(file(name), "utf8").split("\n").filter(Boolean);
				} catch {
					return [];
				}
			});
		},
		clear() {
			waiting.clear();
			dropped = 0;
			for (const name of [CURRENT, PREVIOUS]) rmSync(file(name), { force: true });
		},
	};
}
