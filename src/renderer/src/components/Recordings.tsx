import type { CameraViewModel } from "@shared/camera.types";
import { t } from "@shared/i18n";
import { useState } from "react";
import { useServer } from "../stores/serverStore";
import { RecordingsView } from "./RecordingsView";
import { ServerRecordings } from "./ServerRecordings";

/** Recorded by the server, by the DVR itself, or by both. */
export function Recordings(props: { camera: CameraViewModel; baseUrl: string; onClose: () => void }) {
	const server = !!useServer();
	const both = server && props.camera.recordings;
	const [fromServer, setFromServer] = useState(true);
	const place = both && (
		<div role="radiogroup" aria-label={t("Onde foi gravado")} className="mr-3 flex rounded-full border border-zinc-700 p-0.5">
			{[true, false].map((value) => (
				<button
					key={String(value)}
					type="button"
					role="radio"
					aria-checked={fromServer === value}
					className={`rounded-full px-3 py-1 text-xs transition-colors ${fromServer === value ? "bg-white text-zinc-950" : "text-zinc-300 hover:text-zinc-100"}`}
					onClick={() => setFromServer(value)}
				>
					{value ? t("Servidor") : t("DVR")}
				</button>
			))}
		</div>
	);
	return server && (fromServer || !both) ? <ServerRecordings {...props} place={place} /> : <RecordingsView {...props} place={place} />;
}
