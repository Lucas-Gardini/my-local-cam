import type { Camera, PtzCapabilities, PtzMove, PtzPositions } from "@shared/camera.types";
import { cameraMove, UPRIGHT } from "@shared/orientation";
import { ptzMoveSchema } from "@shared/schemas";
import { classifyFailure } from "@shared/streamFailure";
import { z } from "zod";
import { hasPtz } from "../cameras/relocation";
import { DvrError } from "../recordings/dvr";
import { type Asker, createShared } from "./restraint";
import type { SharedCamera } from "./server";
import type { Admit } from "./upstream";

/** What a page may ask, and nothing else. The sound comes apart, in binary. */
const askedSchema = z.discriminatedUnion("type", [
	z.strictObject({ type: z.literal("move"), move: ptzMoveSchema }),
	z.strictObject({ type: z.literal("stop") }),
	/** Null is the home position. */
	z.strictObject({ type: z.literal("go"), position: z.string().max(256).nullable() }),
	z.strictObject({ type: z.literal("talk") }),
	z.strictObject({ type: z.literal("quiet") }),
]);

/** `none`: the camera has no loudspeaker. `limit`: it lasted as long as it may. */
export type TalkState = "none" | "ready" | "open" | "busy" | "ended" | "limit" | "failed";
export type Told =
	| { type: "ptz"; panTilt: boolean; zoom: boolean }
	| { type: "positions"; home: boolean; positions: PtzPositions["positions"] }
	| { type: "ptz-failed" }
	| { type: "talk"; state: TalkState };

/** One person speaking. */
export interface Speech {
	sound(part: Buffer): void;
	end(): void;
}
export interface Talk {
	/** Whether the camera has a loudspeaker. Undefined: nobody wanted to know anymore when its turn came. */
	check(camera: SharedCamera, wanted: () => boolean): Promise<boolean | undefined>;
	/** Null: somebody else is speaking there. */
	start(camera: SharedCamera, heard: { open(): void; ended(state: "ended" | "limit" | "failed"): void }): Speech | null;
}
export interface ControlSession {
	/** False for what no page of ours would send. */
	hear(text: string): boolean;
	sound(part: Buffer): void;
	/** Stops the camera and the sound at once. */
	end(): void;
}
export interface Control {
	open(camera: SharedCamera, tell: (message: Told) => void): ControlSession;
}
interface Dependencies {
	camera(id: string): Camera | undefined;
	ptz: {
		capabilities(camera: Camera): Promise<PtzCapabilities>;
		/** Null stops. Without renewal it also stops by itself. */
		move(camera: Camera, move: PtzMove | null): Promise<void>;
		positions(camera: Camera): Promise<PtzPositions | null>;
		goTo(camera: Camera, token: string | null): Promise<void>;
	};
	admit?: Admit;
	/** Only for who comes by HTTPS: without it no browser gives the microphone. */
	talk?: Talk;
	now?(): number;
}

const REFUSED_WAIT = 30 * 60_000;
/** How long an answer of the camera is good for: opening and closing the page does not log in again. */
const KNOWN = 30_000;
/** Shorter, for a camera that was only out of reach. */
const UNKNOWN = 10_000;
const refusedPassword = (error: unknown) =>
	error instanceof DvrError ? error.reason === "authentication" : /not\s*authorized|authority|locked/i.test(String(error)) || classifyFailure(String(error)) === "authentication";
/** A device locks the user, not the channel. */
const deviceOf = ({ xaddrs, username, password }: Camera) => JSON.stringify([URL.canParse(xaddrs) ? new URL(xaddrs).hostname : xaddrs, username, password]);

/** Moving and speaking, for the devices that the user allowed. Positions are only called, never saved. */
export function createControl({ camera: find, ptz, admit, talk, now = Date.now }: Dependencies): Control {
	/** ONVIF may refuse a password that the video accepts, so this one is not told to the others. */
	const refusals = new Map<string, number>();
	function refused(camera: Camera) {
		const at = refusals.get(deviceOf(camera));
		// Who edits the camera may have put the password right in the camera itself.
		return at !== undefined && now() < at + REFUSED_WAIT && !(Date.parse(camera.updatedAt) > at);
	}
	const shareTurns = createShared<PtzCapabilities | "none">((found) => (found === "none" ? UNKNOWN : KNOWN), now);
	const sharePositions = createShared<PtzPositions>(() => KNOWN, now);
	const shareSpeaker = createShared<boolean>(() => KNOWN, now);

	/** The channels of a device log in one after the other, so that a wrong password is tried only once. */
	const lines = new Map<string, Promise<unknown>>();
	async function capabilities(camera: Camera, stream: string, wanted: () => boolean) {
		const device = deviceOf(camera);
		const mine = (lines.get(device) ?? Promise.resolve()).then(() => askTurns(camera, stream, wanted));
		lines.set(device, mine);
		try {
			return await mine;
		} finally {
			if (lines.get(device) === mine) lines.delete(device);
		}
	}
	/** Never fails. */
	async function askTurns(camera: Camera, stream: string, wanted: () => boolean): Promise<PtzCapabilities | "none" | undefined> {
		// The turn in the line of the password is kept until the camera answers.
		const admission = await admit?.(stream).catch(() => null);
		try {
			if (admission === null) return "none";
			if (!wanted()) return undefined;
			// Asked again only now: the one in front in the line may have been refused.
			if (refused(camera)) return "none";
			return await ptz.capabilities(camera);
		} catch (error) {
			if (refusedPassword(error)) {
				refusals.set(deviceOf(camera), now());
				// In a DVR it is the same login of the video.
				if (error instanceof DvrError) admission?.heard(JSON.stringify({ type: "error", value: "authentication" }));
			}
			return "none";
		} finally {
			admission?.end();
		}
	}

	/** In each camera, one position on its way and only the newest waiting, whoever asked. */
	const going = new Map<string, { next: (() => Promise<void>) | null }>();
	async function inTurn(id: string, go: () => Promise<void>) {
		const busy = going.get(id);
		if (busy) {
			busy.next = go;
			return;
		}
		const place: { next: (() => Promise<void>) | null } = { next: go };
		going.set(id, place);
		try {
			while (place.next) {
				const run = place.next;
				place.next = null;
				await run();
			}
		} finally {
			going.delete(id);
		}
	}

	return {
		open(shared, tell) {
			const asker: Asker = { ended: false };
			/** The camera this session is moving, which only it may stop when it ends. */
			let moving: Camera | null = null;
			let speech: Speech | null = null;
			let speaks = false;
			const say = (message: Told) => {
				if (!asker.ended) tell(message);
			};

			async function lookForPtz() {
				const camera = find(shared.id);
				const answer = camera && hasPtz(camera) ? await shareTurns(camera.id, camera.updatedAt, asker, (wanted) => capabilities(camera, shared.lowStreamName, wanted)) : null;
				const found = answer === "none" ? null : answer;
				say({ type: "ptz", panTilt: !!found?.panTilt, zoom: !!found?.zoom });
				if (!camera || asker.ended || !(found?.panTilt || found?.zoom)) return;
				const saved = await sharePositions(camera.id, camera.updatedAt, asker, async () => (await ptz.positions(camera)) ?? undefined).catch(() => null);
				if (saved) say({ type: "positions", home: saved.home, positions: saved.positions });
			}
			async function lookForSpeaker() {
				if (asker.ended) return;
				const version = find(shared.id)?.updatedAt ?? "";
				speaks = !!talk && !!(await shareSpeaker(shared.id, version, asker, (wanted) => talk.check(shared, wanted).catch(() => false)));
				say({ type: "talk", state: speaks ? "ready" : "none" });
			}
			const failed = () => say({ type: "ptz-failed" });
			function stop() {
				const camera = moving;
				moving = null;
				return camera ? ptz.move(camera, null) : Promise.resolve();
			}
			function move(asked: PtzMove) {
				const camera = find(shared.id);
				if (!camera) return failed();
				moving = camera;
				ptz.move(camera, cameraMove(asked, camera.orientation ?? UPRIGHT)).catch(failed);
			}
			async function goTo(position: string | null) {
				if (asker.ended) return;
				await stop();
				const camera = find(shared.id);
				if (!camera || asker.ended) return;
				await ptz.goTo(camera, position);
			}
			function speak() {
				if (speech || !talk || !speaks) return;
				// After "quiet" nothing more is said of this one: it could end the next, already being held.
				const mine: Speech | null = talk.start(shared, {
					open: () => speech === mine && say({ type: "talk", state: "open" }),
					ended(state) {
						if (speech !== mine) return;
						speech = null;
						say({ type: "talk", state });
					},
				});
				speech = mine;
				if (!mine) say({ type: "talk", state: "busy" });
			}
			function quiet() {
				const mine = speech;
				speech = null;
				mine?.end();
			}
			// Never together: a DVR counts the wrong passwords of both.
			void lookForPtz().then(lookForSpeaker).catch(() => {});

			return {
				hear(text) {
					let input: unknown;
					try {
						input = JSON.parse(text);
					} catch {
						return false;
					}
					const asked = askedSchema.safeParse(input);
					if (!asked.success || asker.ended) return false;
					const position = asked.data.type === "go" ? asked.data.position : null;
					switch (asked.data.type) {
						case "move":
							move(asked.data.move);
							break;
						case "stop":
							stop().catch(failed);
							break;
						case "go":
							void inTurn(shared.id, () => goTo(position).catch(failed));
							break;
						case "talk":
							speak();
							break;
						case "quiet":
							quiet();
					}
					return true;
				},
				sound: (part) => speech?.sound(part),
				end() {
					if (asker.ended) return;
					asker.ended = true;
					quiet();
					void stop().catch(() => {});
				},
			};
		},
	};
}
