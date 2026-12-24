import type { FloatingState } from "@shared/floating.types";
import { useEffect, useState } from "react";

/** Follows the state kept by the main process, which also changes through the global shortcuts. */
export function useFloating() {
	const [state, setState] = useState<FloatingState | null>(null);
	useEffect(() => {
		let latest = 0;
		function read() {
			const request = ++latest;
			void window.myLocalCam.floating
				.state()
				.then((value) => {
					if (request === latest) setState(value);
				})
				.catch(() => {});
		}
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "floating" || kind === "data" || kind === "restore") read();
		});
		read();
		return () => {
			latest = -1;
			off();
		};
	}, []);
	return state;
}
