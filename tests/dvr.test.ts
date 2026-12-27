import { expect, it } from "vitest";
import { dvrAddress, onvifChannelOf, withOnvifChannel } from "../src/shared/dvr";

it("aceita só o IP e completa o resto", () => {
	expect(dvrAddress("xm", " 192.168.0.20 ")).toBe("xm://192.168.0.20:34567/:0");
	expect(dvrAddress("xm", "192.168.0.20:35000")).toBe("xm://192.168.0.20:35000/:0");
	expect(dvrAddress("xm", "xm://dvr:34567/:3")).toBe("xm://dvr:34567/:0");
	expect(dvrAddress("onvif", "192.168.0.20")).toBe("http://192.168.0.20/onvif/device_service");
	expect(dvrAddress("onvif", "192.168.0.20:8080")).toBe("http://192.168.0.20:8080/onvif/device_service");
	expect(dvrAddress("onvif", "https://dvr/onvif/device_service#channel=4")).toBe("https://dvr/onvif/device_service");
});

it("recusa endereço vazio, com senha ou de outro tipo", () => {
	for (const text of ["", "ana:senha@dvr", "a b", "rtsp://dvr/x"]) {
		expect(dvrAddress("xm", text), text).toBeNull();
		expect(dvrAddress("onvif", text), text).toBeNull();
	}
});

it("guarda o canal ONVIF no próprio endereço, e sem ele vale o primeiro", () => {
	const address = "http://dvr/onvif/device_service";
	expect(onvifChannelOf(address)).toBe(1);
	expect(withOnvifChannel(address, 1)).toBe(address);
	expect(onvifChannelOf(withOnvifChannel(address, 12))).toBe(12);
	expect(withOnvifChannel(`${address}#channel=2`, 3)).toBe(`${address}#channel=3`);
	expect(onvifChannelOf(`${address}#channel=0`)).toBe(1);
});
