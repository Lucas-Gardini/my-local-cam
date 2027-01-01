import { readFragment, readTracks, useAppleTag } from "../../main/clips/mp4";

export interface Init {
	/** `ftyp` and `moov`, which every file repeats at its start. */
	data: Buffer;
	video: string | null;
	audio: string | null;
}
/** go2rtc sends one frame in each. */
export interface Fragment {
	data: Buffer;
	video: boolean;
	/** In video, a frame that opens by itself. */
	key: boolean;
}

const HEADER = 8;
/** One frame of the best camera is far below this. */
const MAX_BOX = 32 * 1024 * 1024;

/** Separates the stream of go2rtc without touching the video. */
export class FragmentReader {
	init: Init | null = null;
	private rest: Buffer[] = [];
	private size = 0;
	private before: Buffer[] = [];
	private moof: Buffer | null = null;
	private videos = new Set<number>();

	feed(chunk: Buffer): Fragment[] {
		this.rest.push(chunk);
		this.size += chunk.length;
		const found: Fragment[] = [];
		for (;;) {
			if (this.size < HEADER) return found;
			if (this.rest[0].length < HEADER) this.rest = [Buffer.concat(this.rest)];
			const length = this.rest[0].readUInt32BE(0);
			const type = this.rest[0].toString("latin1", 4, 8);
			if (length < HEADER || length > MAX_BOX || !/^[a-z\d ]{4}$/i.test(type)) throw new Error("O vídeo recebido não é MP4.");
			if (this.size < length) return found;
			const all = this.rest.length > 1 ? Buffer.concat(this.rest) : this.rest[0];
			const box = Buffer.from(all.subarray(0, length));
			this.rest = [all.subarray(length)];
			this.size -= length;
			const fragment = this.take(type, box);
			if (fragment) found.push(fragment);
		}
	}

	private take(type: string, box: Buffer): Fragment | null {
		if (!this.init) {
			this.before.push(box);
			if (type !== "moov") return null;
			const tracks = readTracks(useAppleTag(box));
			for (const track of tracks) if (track.video) this.videos.add(track.id);
			this.init = {
				data: Buffer.concat(this.before),
				video: tracks.find(({ video }) => video)?.codec ?? null,
				audio: tracks.find(({ video }) => !video)?.codec ?? null,
			};
			return null;
		}
		if (type === "moof") {
			this.moof = box;
			return null;
		}
		const { moof } = this;
		this.moof = null;
		if (type !== "mdat" || !moof) return null;
		const [track] = readFragment(moof, 0);
		if (!track) return null;
		return { data: Buffer.concat([moof, box]), video: this.videos.has(track[0]), key: !!track[1][0]?.key };
	}
}
