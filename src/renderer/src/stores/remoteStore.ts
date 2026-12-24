import type { RemoteState } from "@shared/remote.types";
import { useEffect, useState } from "react";

/** Follows the main process, which changes on its own when devices connect and leave. */
export function useRemote() {
	const [state, setState] = useState<RemoteState | null>(null);
	useEffect(() => {
		let latest = 0;
		function read() {
			const request = ++latest;
			void window.myLocalCam.remote
				.state()
				.then((value) => {
					if (request === latest) setState(value);
				})
				.catch(() => {});
		}
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "remote" || kind === "data" || kind === "restore") read();
		});
		read();
		return () => {
			latest = -1;
			off();
		};
	}, []);
	return state;
}
