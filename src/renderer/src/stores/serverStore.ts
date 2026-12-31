import type { ServerState } from "@shared/server.types";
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
			if (kind === "server" || kind === "data" || kind === "restore") read();
		});
		read();
		return () => {
			latest = -1;
			off();
		};
	}, []);
	return state;
}

export const ServerContext = createContext<ServerState | null>(null);
/** Where the cameras on screen are: null while they are the ones of this computer. */
export function useServer() {
	const server = useContext(ServerContext);
	return server?.active ? server : null;
}
