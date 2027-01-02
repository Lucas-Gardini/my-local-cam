import { expect, it } from "vitest";
import { describeFailure, watchNegotiation } from "../src/renderer/src/lib/streamFailure";
// @ts-expect-error plain script of the remote page
import { describeFailure as describeThere } from "../src/main/remote/page/text.js";
import { classifyFailure, type FailureReason } from "../src/shared/streamFailure";

// Recorded from go2rtc 1.11.0 against simulated cameras.
it.each([
	["mse: streams: wrong user/pass", "authentication"],
	['mse: streams: wrong response: {"AliveInterval":0,"Ret":203,"SessionID":"0x00000000"}', "authentication"],
	['mse: streams: wrong response: {"Ret" : 106}', "authentication"],
	["mse: streams: read tcp 192.168.0.5:62583->192.168.0.9:554: i/o timeout", "timeout"],
	["mse: streams: read tcp 192.168.0.5:54014->192.168.0.9:554: i/o timeout", "timeout"],
	["mse: streams: dial tcp 192.168.0.9:554: connectex: Nenhuma conexão pôde ser feita", "unavailable"],
	["mse: streams: dial tcp: lookup cam.lan: no such host", "unavailable"],
	["mse: streams: read tcp 192.168.0.5:40312->192.168.0.9:554: wsarecv: Foi forçado o cancelamento", "unavailable"],
	["mse: streams: codecs not matched: video:H265 => video:H264", "unsupported-codec"],
	["mse: streams: wrong response on DESCRIBE", "unknown"],
	["", "unknown"],
])("classifica %s", (detail, reason) => {
	expect(classifyFailure(detail)).toBe(reason);
});

function negotiate(...messages: Array<[type: string, value: string]>) {
	const reasons: FailureReason[] = [];
	const read = watchNegotiation((reason) => reasons.push(reason));
	for (const [type, value] of messages) read({ type, value });
	return reasons;
}
const sdp = (video: string) =>
	`v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 102\r\nc=IN IP4 0.0.0.0\r\na=${video}\r\nm=audio 9 UDP/TLS/RTP/SAVPF 8\r\na=sendonly\r\n`;
const noMatch = "streams: codecs not matched: video:H265 => video:H264";

it("avisa na primeira recusa de senha, uma vez só", () => {
	expect(
		negotiate(["error", "mse: streams: wrong user/pass"], ["error", "webrtc/offer: streams: wrong user/pass"]),
	).toEqual(["authentication"]);
});

it("reconhece o formato não aceito quando só o som abre", () => {
	expect(
		negotiate(["mse", 'video/mp4; codecs="mp4a.40.2"'], ["webrtc/answer", sdp("inactive")]),
	).toEqual(["unsupported-codec"]);
});

it("espera a última alternativa antes de recusar o formato", () => {
	const both: Array<[string, string]> = [
		["error", `mse: ${noMatch}`],
		["error", `webrtc/offer: ${noMatch}`],
	];
	expect(negotiate(...both)).toEqual([]);
	expect(negotiate(...both, ["error", `mjpeg: ${noMatch}`])).toEqual(["unsupported-codec"]);
});

it("não recusa o formato se um dos caminhos leva vídeo", () => {
	expect(
		negotiate(["mse", 'video/mp4; codecs="mp4a.40.2"'], ["webrtc/answer", sdp("sendonly")]),
	).toEqual([]);
	expect(
		negotiate(["mse", 'video/mp4; codecs="avc1.640028,flac"'], ["webrtc/answer", sdp("inactive")]),
	).toEqual([]);
	expect(
		negotiate(["webrtc/answer", sdp("sendonly")], ["error", "mse: streams: wrong response on DESCRIBE"]),
	).toEqual([]);
});

it("explica cada causa e a ação que resolve", () => {
	const of = (reason: FailureReason | null, quality: "high" | "low" = "high") =>
		describeFailure({ status: "offline", reason }, quality);
	expect(of("authentication")).toMatchObject({ title: "Senha recusada", action: "edit" });
	expect(of("unsupported-codec")).toMatchObject({ title: "Formato não aceito", action: "sd" });
	expect(of("unsupported-codec", "low").action).toBeNull();
	expect(of("unsupported-codec", "low").hint).toMatch(/H\.264/);
	expect(of("timeout").title).toBe("Câmera não responde");
	expect(of("unavailable").title).toBe("Câmera não responde");
	expect(of("unknown").title).toBe("Sinal interrompido");
	expect(of(null).title).toBe("Sinal interrompido");
	expect(describeFailure({ status: "stalled", reason: null }, "high").title).toBe("Vídeo parado");
});

it("a página dos celulares explica cada causa com uma mensagem própria", () => {
	const causes: FailureReason[] = ["authentication", "timeout", "unavailable", "unsupported-codec", "unknown"];
	expect(new Set(causes.map((cause) => describeThere(`mse: ${cause}`))).size).toBe(causes.length);
});
