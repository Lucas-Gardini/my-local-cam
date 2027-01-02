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
export function createWatch({ now, asking, reaching, opening, silence }) {
	const limits = { asked: asking, answered: reaching, connected: opening };
	let last = 0;
	let playing = false;
	let before = "asked";
	let at = now();
	return {
		/** `step`: "asked", "answered" or "connected". Each one has its own time, or a slow one would spend that of the next. */
		seen(pictures, visible, step) {
			if (pictures !== last || step !== before || !visible) at = now();
			last = pictures;
			before = step;
			// A connection that closed has no count anymore.
			playing ||= pictures > 0;
			if (now() - at >= (playing ? silence : limits[step])) return "lost";
			return playing ? "playing" : "waiting";
		},
	};
}

// Each camera keeps its own authorized WebSocket. Only the local transport is shared.
let shared;
function acquire() {
	if (!shared || shared.next > 1023) {
		const link = new RTCPeerConnection({ iceServers: [] });
		const ready = {};
		ready.promise = new Promise(resolve => { ready.resolve = resolve; });
		shared = { link, next: 0, count: 0, ready };
	}
	const group = shared;
	const id = group.next++;
	group.count++;
	const channel = group.link.createDataChannel("video", { negotiated: true, id });
	channel.binaryType = "arraybuffer";
	return { group, channel, id, release() {
		channel.close();
		if (--group.count) return;
		if (shared === group) shared = null;
		group.link.close();
	} };
}

export function assembleVideo(append) {
	let parts = [];
	let size = 0;
	return (packet) => {
		const bytes = new Uint8Array(packet);
		size += bytes.length - 1;
		if (bytes.length < 2 || bytes[0] > 1 || size > 8 * 1024 * 1024) throw Error("Invalid video fragment");
		parts.push(bytes.subarray(1));
		if (!bytes[0]) return;
		const combined = new Uint8Array(size);
		let offset = 0;
		for (const part of parts) {
			combined.set(part, offset);
			offset += part.length;
		}
		parts = [];
		size = 0;
		append(combined.buffer);
	};
}

export function openDataVideo({ address, formats, connected, shown, ended, VideoMSE }) {
	const { group, channel, id, release } = acquire();
	const { link, ready } = group;
	const socket = new WebSocket(`${address}&formats=${encodeURIComponent(formats)}`);
	const video = document.createElement("video");
	Object.assign(video, { muted: true, autoplay: true, playsInline: true, className: "direct" });
	const near = { video, shown: false, sound: false, close };
	const watch = createWatch({ now: () => performance.now(), asking: 6000, reaching: 3000, opening: 10000, silence: 3000 });
	let answered = false;
	let over = false;
	let started = false;
	let opened = false;
	function stop() {
		over = true;
		clearInterval(timer);
		if (!id && !answered) ready.resolve(null);
		socket.close();
		release();
	}
	function close() {
		if (!over) stop();
		video.removeAttribute("src");
		video.srcObject = null;
		video.remove();
	}
	function end(reason) {
		if (over) return;
		stop();
		ended(reason ?? (channel.readyState === "open" ? "camera" : "network"));
	}
	const timer = setInterval(() => {
		const connected = channel.readyState === "open";
		const pictures = video.videoWidth && !video.paused ? video.currentTime : 0;
		const state = watch.seen(pictures, !document.hidden, connected ? "connected" : answered ? "answered" : "asked");
		if (state === "lost") end(near.shown || !connected ? "network" : "camera");
		else if (state === "playing" && !near.shown && video.videoWidth) {
			near.shown = true;
			shown();
		}
	}, 250);
	async function start() {
		if (started || over || !opened || socket.readyState !== WebSocket.OPEN) return;
		started = true;
		try {
			if (!id) {
				await link.setLocalDescription(await link.createOffer());
				if (!over) socket.send(JSON.stringify({ id, offer: link.localDescription.sdp }));
			} else {
				const peer = await ready.promise;
				if (!peer) return end("network");
				answered = true;
				if (!over) socket.send(JSON.stringify({ id, peer }));
			}
		} catch { end("network"); }
	}
	socket.onopen = start;
	socket.onmessage = async ({ data }) => {
		try {
			const { peer, sdp } = JSON.parse(data);
			await link.setRemoteDescription({ type: "answer", sdp });
			answered = true;
			ready.resolve(peer);
		} catch { end("network"); }
	};
	socket.onclose = () => end();
	channel.onopen = () => { if (!over) connected(); };
	channel.onclose = channel.onerror = () => end("network");
	video.onerror = () => end("format");
	const mse = new VideoMSE(video, {
		isActive: () => !over,
		isCurrent: handler => handler === mse.appendBuffer,
		onOpen() { opened = true; start(); },
		onError: () => end("camera"),
	});
	const receive = assembleVideo(mse.appendBuffer);
	channel.onmessage = ({ data }) => {
		if (over) return;
		try {
			if (typeof data !== "string") return receive(data);
			const { type, value } = JSON.parse(data);
			if (type !== "mse") return end("camera");
			near.sound = /mp4a|flac|opus|alaw|ulaw/i.test(value);
			mse.addSourceBuffer(value);
		} catch { end("format"); }
	};
	video.play().catch(() => {});
	return near;
}

/** go2rtc accepts the sound alone when it cannot send the format of the picture, and says nothing. */
export function carriesPicture(sdp) {
	const video = /^m=video [1-9][\s\S]*?(?=^m=|$(?![\s\S]))/m.exec(sdp)?.[0];
	return !!video && /^a=(sendonly|sendrecv)\r?$/m.test(video);
}
/** What failed here may be only this camera, and then the others go on by the short way. */
export const reasonOf = ({ answered, connected, shown }) => (shown || (answered && !connected) ? "network" : "camera");

/** `ended` gets "format" when this camera cannot come this way, "never" when it was refused, or the reason above. The last picture stays until `close`. */
export function openDirect({ address, muted, shown, ended }) {
	const video = document.createElement("video");
	Object.assign(video, { muted, autoplay: true, playsInline: true, className: "direct" });
	// Cameras send a whole picture each 2 to 5 s, and nothing shows before one.
	const watch = createWatch({ now: () => performance.now(), asking: 5000, reaching: 2500, opening: 10_000, silence: 3000 });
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
	function end(reason) {
		if (over) return;
		stop();
		ended(reason ?? reasonOf({ answered, connected, shown: near.shown }));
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
			end("never");
		}
	};
	socket.onmessage = async ({ data }) => {
		const { type, value } = JSON.parse(data);
		if (type === "error") return end("never");
		if (type !== "webrtc/answer") return;
		if (!carriesPicture(value)) return end("format");
		answered = true;
		near.sound = /^m=audio [1-9][\s\S]*?^a=sendonly/m.test(value.slice(value.search(/^m=audio/m)));
		await link.setRemoteDescription({ type: "answer", sdp: value }).catch(() => end("never"));
	};
	socket.onclose = () => end();
	const timer = setInterval(async () => {
		const stats = await link.getStats().catch(() => new Map());
		if (over) return;
		const pictures = [...stats.values()].find(({ type, kind }) => type === "inbound-rtp" && kind === "video")?.framesDecoded ?? 0;
		const state = watch.seen(pictures, !document.hidden, connected ? "connected" : answered ? "answered" : "asked");
		if (state === "lost") end();
		else if (state === "playing" && !near.shown && video.videoWidth) {
			near.shown = true;
			shown();
		}
	}, 250);
	return near;
}
