import { locale } from "@shared/i18n";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { alreadyOpened, lightUp } from "./lib/opening";
import "./styles/globals.css";
import "./styles/opening.css";

document.documentElement.lang = locale();
const container = document.getElementById("root");
if (!container) {
	throw new Error("Elemento #root não encontrado.");
}

const root = createRoot(container);
// The floating camera opens during a game: it loads only what it shows.
const floating = location.hash === "#flutuante";
const lit = floating || alreadyOpened() ? Promise.resolve() : lightUp(container);
const view = lit.then(() => (floating ? import("./FloatingCamera") : import("./App")));
void view.then(({ default: View }) =>
	root.render(
		<StrictMode>
			<View />
		</StrictMode>,
	),
);
