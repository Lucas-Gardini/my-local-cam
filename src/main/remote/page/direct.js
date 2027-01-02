// The video straight from the house, when this device is in the same network. Otherwise it comes through the internet.
const RETRY = 60_000;

/** Whether it is worth looking for the short way. One camera looks, and the others follow it. */
export function createPath({ now }) {
	let state = "new";
	let looking = false;
	let retryAt = 0;
	return {
		sure: () => state === "good",
		shouldTry() {
			if (state === "good") return true;
			if (looking || (state === "bad" && now() < retryAt)) return false;
			looking = true;
			return true;
		},
		worked() {
			state = "good";
			looking = false;
		},
		failed() {
			state = "bad";
			looking = false;
			retryAt = now() + RETRY;
		},
		/** Who was looking gave up for another reason. */
		cancel() {
			looking = false;
		},
		/** The app came back to the screen. */
		again() {
			if (state === "bad") state = "new";
		},
		networkChanged() {
			state = "new";
		},
	};
}

/** The connection takes long to say that it ended (6.6 s in an iPhone), so the pictures themselves are counted. */
export function createWatch({ now, opening, silence }) {
	let last = 0;
	let at = now();
	return {
		seen(pictures, visible) {
			if (pictures !== last || !visible) at = now();
			last = pictures;
			if (now() - at >= (last ? silence : opening)) return "lost";
			return last ? "playing" : "waiting";
		},
	};
}

/** go2rtc accepts the sound alone when it cannot send the format of the picture, and says nothing. */
export function carriesPicture(sdp) {
	const video = /^m=video [1-9][\s\S]*?(?=^m=|$(?![\s\S]))/m.exec(sdp)?.[0];
	return !!video && /^a=(sendonly|sendrecv)\r?$/m.test(video);
}
/** What failed here may be only this camera, and then the others go on by the short way. */
export const reasonOf = ({ answered, connected, shown }) => (shown || (answered && !connected) ? "network" : "camera");

/** `ended` gets "never" when this camera does not work this way, or the reason above. The last picture stays until `close`. */
export function openDirect({ address, muted, shown, ended }) {
	const video = document.createElement("video");
	Object.assign(video, { muted, autoplay: true, playsInline: true, className: "direct" });
	const watch = createWatch({ now: () => performance.now(), opening: 3000, silence: 3000 });
	const link = new RTCPeerConnection({ iceServers: [] });
	const socket = new WebSocket(address);
	const near = { video, shown: false, sound: false, close };
	let over = false;
	let answered = false;
	let connected = false;

	function stop() {
		over = true;
		clearInterval(timer);
		socket.close();
		link.close();
	}
	function close() {
		if (!over) stop();
		video.srcObject = null;
		video.remove();
	}
	function end(never) {
		if (over) return;
		stop();
		ended(never ? "never" : reasonOf({ answered, connected, shown: near.shown }));
	}
	link.oniceconnectionstatechange = () => {
		if (["connected", "completed"].includes(link.iceConnectionState)) connected = true;
	};
	link.ontrack = ({ track }) => {
		video.srcObject ??= new MediaStream();
		video.srcObject.addTrack(track);
		video.play().catch(() => {});
	};
	socket.onopen = async () => {
		try {
			const picture = link.addTransceiver("video", { direction: "recvonly" });
			link.addTransceiver("audio", { direction: "recvonly" });
			// An iPhone accepts H.265 this way and shows nothing. Those cameras go on through the internet.
			const formats = RTCRtpReceiver.getCapabilities("video").codecs.filter(({ mimeType }) => /\/(H264|rtx)$/i.test(mimeType));
			picture.setCodecPreferences(formats);
			await link.setLocalDescription(await link.createOffer());
			if (!over) socket.send(JSON.stringify({ type: "webrtc/offer", value: link.localDescription.sdp }));
		} catch {
			end(true);
		}
	};
	socket.onmessage = async ({ data }) => {
		const { type, value } = JSON.parse(data);
		if (type === "error") return end(true);
		if (type !== "webrtc/answer") return;
		if (!carriesPicture(value)) return end(true);
		answered = true;
		near.sound = /^m=audio [1-9][\s\S]*?^a=sendonly/m.test(value.slice(value.search(/^m=audio/m)));
		await link.setRemoteDescription({ type: "answer", sdp: value }).catch(() => end(true));
	};
	socket.onclose = () => end();
	const timer = setInterval(async () => {
		const stats = await link.getStats().catch(() => new Map());
		if (over) return;
		const pictures = [...stats.values()].find(({ type, kind }) => type === "inbound-rtp" && kind === "video")?.framesDecoded ?? 0;
		const state = watch.seen(pictures, !document.hidden);
		if (state === "lost") end();
		else if (state === "playing" && !near.shown && video.videoWidth) {
			near.shown = true;
			shown();
		}
	}, 250);
	return near;
}
