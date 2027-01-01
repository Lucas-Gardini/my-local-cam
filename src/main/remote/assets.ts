import savedPlayer from "../../renderer/src/lib/saved-player.js?raw";
import timeline from "../../renderer/src/lib/timeline.js?raw";
import videoClient from "../../renderer/src/lib/video-rtc.js?raw";
import app from "./page/app.js?raw";
import icon180 from "./page/icon-180.png?inline";
import icon192 from "./page/icon-192.png?inline";
import icon512 from "./page/icon-512.png?inline";
import dom from "./page/dom.js?raw";
import page from "./page/index.html?raw";
import manifest from "./page/manifest.webmanifest?raw";
import replay from "./page/replay.js?raw";
import style from "./page/style.css?raw";
import texts from "./page/text.js?raw";
import viewer from "./page/view.js?raw";

const text = (type: string, body: string) => ({ type: `${type}; charset=utf-8`, body });
const png = (dataUrl: string) => ({
	type: "image/png",
	body: Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"),
});

/** Every file the remote server can deliver. */
export const pageAssets: Record<string, { type: string; body: string | Buffer }> = {
	"/": text("text/html", page),
	"/app.js": text("text/javascript", app),
	"/dom.js": text("text/javascript", dom),
	"/replay.js": text("text/javascript", replay),
	"/saved-player.js": text("text/javascript", savedPlayer),
	"/text.js": text("text/javascript", texts),
	"/timeline.js": text("text/javascript", timeline),
	"/view.js": text("text/javascript", viewer),
	"/video-rtc.js": text("text/javascript", videoClient),
	"/style.css": text("text/css", style),
	"/manifest.webmanifest": text("application/manifest+json", manifest),
	"/icon-180.png": png(icon180),
	"/icon-192.png": png(icon192),
	"/icon-512.png": png(icon512),
};
