import type { RecordingSummary, ServerState } from "@shared/server.types";
import { createContext, useContext, useEffect, useState } from "react";

/** Follows the main process, whose connection falls and comes back on its own. */
export function useServerState() {
	const [state, setState] = useState<ServerState | null>(null);
	useEffect(() => {
		let latest = 0;
		function read() {
			const request = ++latest;
			void window.myLocalCam.server
				.state()
				.then((value) => {
					if (request === latest) setState(value);
				})
				.catch(() => {});
		}
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "server" || kind === "data" || kind === "restore" || kind === "updates") read();
		});
		read();
		return () => {
			latest = -1;
			off();
		};
	}, []);
	return state;
}

const SUMMARY = 5000;
/** Null without the server. The clock covers what changes without a warning. */
export function useRecordingSummary(connected: boolean) {
	const [summary, setSummary] = useState<RecordingSummary | null>(null);
	useEffect(() => {
		setSummary(null);
		if (!connected) return;
		let current = true;
		const read = () =>
			void window.myLocalCam.server
				.recording()
				.then((value) => current && setSummary(value))
				.catch(() => {});
		read();
		const timer = window.setInterval(read, SUMMARY);
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "recording") read();
		});
		return () => {
			current = false;
			window.clearInterval(timer);
			off();
		};
	}, [connected]);
	return summary;
}

export const ServerContext = createContext<ServerState | null>(null);
/** Where the cameras on screen are: null while they are the ones of this computer. */
export function useServer() {
	const server = useContext(ServerContext);
	return server?.active ? server : null;
}
