import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";

/** Free right now, for what must know its port before opening it. */
export async function freePort(): Promise<number> {
	const server = createServer().listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address() as AddressInfo;
	server.close();
	await once(server, "close");
	return port;
}
