import type { UpdateState } from "@shared/settings.types";
import { useEffect, useState } from "react";

export function useUpdates() {
	const [state, setState] = useState<UpdateState | null>(null);
	useEffect(() => {
		let active = true;
		const read = () =>
			void window.myLocalCam.updates
				.state()
				.then((value) => {
					if (active) setState(value);
				})
				.catch(() => {});
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "updates") read();
		});
		read();
		return () => {
			active = false;
			off();
		};
	}, []);
	return [state, setState] as const;
}
