import { expect, it, vi } from "vitest";
import { RTCPeerConnection } from "werift";
import { createDataVideo, dataOffer } from "../src/server/outside/dataVideo";
// @ts-expect-error plain script of the remote page
import { assembleVideo } from "../src/main/remote/page/direct.js";

it("only negotiates data and ignores addresses provided by a phone", () => {
	const offer = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
	expect(dataOffer(offer + "a=candidate:1 1 UDP 42 192.168.0.2 9000 typ host\r\na=end-of-candidates\r\n")).toBe(offer);
	expect(() => dataOffer(offer + "m=audio 9 RTP/AVP 0\r\n")).toThrow();
	expect(() => dataOffer("v=0\r\n")).toThrow();
});

it("bounds partial fragments and keeps successive MP4 messages separate", () => {
	const append = vi.fn();
	const receive = assembleVideo(append);
	receive(Uint8Array.of(0, 1, 2));
	expect(append).not.toHaveBeenCalled();
	receive(Uint8Array.of(1, 3));
	receive(Uint8Array.of(1, 4));
	expect(append.mock.calls.map(([data]) => [...new Uint8Array(data)])).toEqual([[1, 2, 3], [4]]);
	expect(() => receive(new Uint8Array(8 * 1024 * 1024 + 2))).toThrow();
});

it("shares one peer within a device and closes each camera independently", async () => {
	const pc = new RTCPeerConnection({
		iceServers: [],
		iceUseDefaultStunServer: false,
		iceUseIpv6: false,
		iceAdditionalHostAddresses: ["127.0.0.1"],
	});
	const pool = createDataVideo(async () => "127.0.0.1", "127.0.0.1");
	try {
		const first = pc.createDataChannel("video", { negotiated: true, id: 0 });
		await pc.setLocalDescription(await pc.createOffer());
		const received = vi.fn();
		first.onMessage.subscribe(assembleVideo(received));
		const open = vi.fn();
		const close = vi.fn();
		const answer = vi.fn();
		const callbacks = { open, close, answer };
		const route = pool.attach("phone", { id: 0, offer: pc.localDescription!.sdp }, callbacks);
		await vi.waitFor(() => expect(answer).toHaveBeenCalled(), {
			timeout: 3000,
		});
		const [peer, sdp] = answer.mock.calls[0];
		await pc.setRemoteDescription({ type: "answer", sdp });
		await vi.waitFor(() => expect(open).toHaveBeenCalledOnce(), {
			timeout: 6000,
		});
		const bytes = Buffer.alloc(43001, 8);
		route.send(bytes);
		await vi.waitFor(() => expect(received).toHaveBeenCalledOnce());
		expect(Buffer.from(received.mock.calls[0][0]).equals(bytes)).toBe(true);
		expect(() => pool.attach("other", { peer, id: 1 }, callbacks)).toThrow();
		expect(() => pool.attach("phone", { peer, id: 0 }, callbacks)).toThrow();
		const next = pc.createDataChannel("video", { negotiated: true, id: 1 });
		const second = vi.fn();
		next.onMessage.subscribe(second);
		const another = pool.attach("phone", { peer, id: 1 }, { ...callbacks, close: vi.fn() });
		await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
		route.end();
		another.send("format");
		await vi.waitFor(() => expect(second).toHaveBeenCalledWith("format"));
		another.end();
		expect(() => pool.attach("phone", { peer, id: 2 }, callbacks)).toThrow();
	} finally {
		pool.close();
		await pc.close();
	}
}, 15000);
