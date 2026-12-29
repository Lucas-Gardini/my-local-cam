import { locale } from "@shared/i18n";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import "./styles/globals.css";

document.documentElement.lang = locale();
const container = document.getElementById("root");
if (!container) {
	throw new Error("Elemento #root não encontrado.");
}

const root = createRoot(container);
// The floating camera opens during a game: it loads only what it shows.
const view = location.hash === "#flutuante" ? import("./FloatingCamera") : import("./App");
void view.then(({ default: View }) =>
	root.render(
		<StrictMode>
			<View />
		</StrictMode>,
	),
);
