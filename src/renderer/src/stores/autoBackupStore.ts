import type { AutoBackupState } from "@shared/autoBackup";
import { useEffect, useState } from "react";

/** Follows the main process, which makes the copies on its own. */
export function useAutoBackup() {
	const [state, setState] = useState<AutoBackupState | null>(null);
	useEffect(() => {
		let latest = 0;
		function read() {
			const request = ++latest;
			void window.myLocalCam.autoBackup
				.state()
				.then((value) => {
					if (request === latest) setState(value);
				})
				.catch(() => {});
		}
		const off = window.myLocalCam.session.onChange((kind) => {
			if (kind === "backup") read();
		});
		read();
		return () => {
			latest = -1;
			off();
		};
	}, []);
	return state;
}
