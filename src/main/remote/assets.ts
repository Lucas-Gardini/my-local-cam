import { createHash } from "node:crypto";
import savedPlayer from "../../renderer/src/lib/saved-player.js?raw";
import timeline from "../../renderer/src/lib/timeline.js?raw";
import videoClient from "../../renderer/src/lib/video-rtc.js?raw";
import app from "./page/app.js?raw";
import icon180 from "./page/icon-180.png?inline";
import icon192 from "./page/icon-192.png?inline";
import icon512 from "./page/icon-512.png?inline";
import control from "./page/control.js?raw";
import direct from "./page/direct.js?raw";
import dom from "./page/dom.js?raw";
import page from "./page/index.html?raw";
import install from "./page/install.js?raw";
import manifest from "./page/manifest.webmanifest?raw";
import microphone from "./page/microphone.js?raw";
import replay from "./page/replay.js?raw";
import style from "./page/style.css?raw";
import texts from "./page/text.js?raw";
import viewer from "./page/view.js?raw";
import worker from "./page/worker.js?raw";

const text = (type: string, body: string) => ({ type: `${type}; charset=utf-8`, body });
const png = (dataUrl: string) => ({
	type: "image/png",
	body: Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"),
});

/** Every file the remote server can deliver. */
export const pageAssets: Record<string, { type: string; body: string | Buffer }> = {
	"/": text("text/html", page),
	"/app.js": text("text/javascript", app),
	"/control.js": text("text/javascript", control),
	"/direct.js": text("text/javascript", direct),
	"/dom.js": text("text/javascript", dom),
	"/install.js": text("text/javascript", install),
	"/microphone.js": text("text/javascript", microphone),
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

const kept = Object.keys(pageAssets).filter((file) => !/icon|manifest/.test(file));
/** Changes with what it keeps: that is how a device learns that there is another page. */
const version = createHash("sha256").update(kept.map((file) => pageAssets[file].body).join("\n")).digest("hex").slice(0, 12);
/** Only for who comes from the internet: browsers refuse this without HTTPS. */
export const outsideAssets: typeof pageAssets = {
	"/worker.js": text("text/javascript", worker.replace("VERSION", version).replace("PAGE_FILES", JSON.stringify(kept))),
};
