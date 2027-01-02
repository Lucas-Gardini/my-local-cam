import type { OutsideState } from "@shared/outside.types";
import { useEffect, useState } from "react";

/** The access from the internet. Null without the server, which is who has it. */
export function useOutside(connected = true) {
	const [state, setState] = useState<OutsideState | null>(null);
	useEffect(() => {
		setState(null);
		if (!connected) return;
		let active = true;
		const read = () =>
			void window.myLocalCam.outside
				.state()
				.then((value) => active && setState(value))
				.catch(() => {});
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "outside") read();
		});
		read();
		return () => {
			active = false;
			off();
		};
	}, [connected]);
	return [state, setState] as const;
}
