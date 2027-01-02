import type { Camera, PtzCapabilities, PtzMove, PtzPositions } from "@shared/camera.types";
import { cameraMove, UPRIGHT } from "@shared/orientation";
import { ptzMoveSchema } from "@shared/schemas";
import { classifyFailure } from "@shared/streamFailure";
import { z } from "zod";
import { hasPtz } from "../cameras/relocation";
import { DvrError } from "../recordings/dvr";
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
	/** Whether the camera has a loudspeaker. */
	check(camera: SharedCamera): Promise<boolean>;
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
const refusedPassword = (error: unknown) =>
	error instanceof DvrError ? error.reason === "authentication" : /not authorized/i.test(String(error)) || classifyFailure(String(error)) === "authentication";

/** Moving and speaking, for the devices that the user allowed. Positions are only called, never saved. */
export function createControl({ camera: find, ptz, admit, talk, now = Date.now }: Dependencies): Control {
	/** ONVIF may refuse a password that the video accepts, so this one is not told to the others. */
	const refusals = new Map<string, { updatedAt: string; until: number }>();

	async function capabilities(camera: Camera, stream: string) {
		const refusal = refusals.get(camera.id);
		if (refusal?.updatedAt === camera.updatedAt && now() < refusal.until) return null;
		const admission = await admit?.(stream);
		admission?.end();
		if (admission === null) return null;
		try {
			return await ptz.capabilities(camera);
		} catch (error) {
			if (refusedPassword(error)) refusals.set(camera.id, { updatedAt: camera.updatedAt, until: now() + REFUSED_WAIT });
			return null;
		}
	}

	return {
		open(shared, tell) {
			let ended = false;
			/** The camera this session is moving, which only it may stop when it ends. */
			let moving: Camera | null = null;
			let speech: Speech | null = null;
			let speaks = false;
			/** One position after the other, in the order they were asked. */
			let going = Promise.resolve();
			const say = (message: Told) => {
				if (!ended) tell(message);
			};

			async function lookForPtz() {
				const camera = find(shared.id);
				const found = camera && hasPtz(camera) ? await capabilities(camera, shared.lowStreamName) : null;
				say({ type: "ptz", panTilt: !!found?.panTilt, zoom: !!found?.zoom });
				if (!camera || ended || !(found?.panTilt || found?.zoom)) return;
				const saved = await ptz.positions(camera).catch(() => null);
				if (saved) say({ type: "positions", home: saved.home, positions: saved.positions });
			}
			async function lookForSpeaker() {
				speaks = !!talk && (await talk.check(shared).catch(() => false));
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
				await stop();
				const camera = find(shared.id);
				if (!camera || ended) return;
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
					if (!asked.success || ended) return false;
					const position = asked.data.type === "go" ? asked.data.position : null;
					switch (asked.data.type) {
						case "move":
							move(asked.data.move);
							break;
						case "stop":
							stop().catch(failed);
							break;
						case "go":
							going = going.then(() => goTo(position)).catch(failed);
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
					if (ended) return;
					ended = true;
					quiet();
					void stop().catch(() => {});
				},
			};
		},
	};
}
