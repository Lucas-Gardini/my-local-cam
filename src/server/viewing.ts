import { classifyFailure } from "@shared/streamFailure";
import type { Admit } from "../main/remote/upstream";
import type { Gate } from "./recording/gate";

/** Whoever watches waits in the same line as the recording: a DVR counts the wrong passwords of both. */
export function createAdmission(gate: Gate, keyOf: (stream: string) => string | null): Admit {
	return async (stream) => {
		const key = keyOf(stream);
		if (!key) return { heard() {}, end() {} };
		const done = await gate.turn(key);
		if (gate.blocked(key)) {
			done();
			return null;
		}
		let answered = false;
		return {
			heard(message) {
				const { type, value } = message === null ? { type: "video", value: "" } : (JSON.parse(message) as { type?: string; value?: unknown });
				if (type === "error") {
					if (classifyFailure(String(value)) === "authentication") gate.refuse(key);
				} else if (!answered) gate.accept(key);
				if (answered) return;
				answered = true;
				done();
			},
			end: done,
		};
	};
}
