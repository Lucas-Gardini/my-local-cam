import { t } from "@shared/i18n";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type AddressInfo, isIP } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import type { Orientation } from "@shared/orientation";
import type { RecordingWarning } from "@shared/recordingWarnings";
import type { SavedDay } from "@shared/savedRecordings";
import { classifyFailure } from "@shared/streamFailure";
import type { Access, StoredDevice } from "./access";
import { isPrivateAddress } from "./address";
import type { Control, ControlSession } from "./control";
import { createBudget } from "./restraint";
import { sendFile } from "./sendFile";
import type { RemoteLayout } from "./shared";
import { type Admit, openUpstream } from "./upstream";
import { createHeaderRepair } from "./videoHeader";

const MAX_WATCHERS = 4;
const MAX_STREAMS_PER_DEVICE = 9;
const MAX_REQUESTS = 4;
const MAX_BACKLOG = 8 * 1024 * 1024;
/** A video asks for a few parts at a time, and leaves the old ones behind when it moves. */
const MAX_FILES_PER_DEVICE = 12;
/** A paused video goes on holding its connection. One that vanished would too. */
const FILE_SILENCE = 5 * 60_000;
/** One for the camera on screen, and another while it changes. */
const MAX_CONTROLS_PER_DEVICE = 2;
const MAX_CONTROLS = 16;
/** Holding a button renews it twice a second, and each touch is two orders. */
const ORDERS = { perSecond: 20, atOnce: 60 };
/** The voice is 25 parts a second. A network that comes back delivers many at once, and the old ones are thrown away. */
const SOUNDS = { perSecond: 50, atOnce: 1500 };
/** Opening asks more of the house than an order does. */
const OPENING = 3;
/** What a device that does not read may leave waiting, in bytes. */
const MAX_UNREAD = 65_536;
const PORT_BUSY = "EADDRINUSE";

export interface SharedCamera {
	id: string;
	name: string;
	orientation: Orientation;
	lowStreamName: string;
	highStreamName: string;
}
export interface Recordings {
	day(camera: string, day: string): SavedDay;
	/** Null for anything that is not in the catalog of that camera. */
	find(camera: string, file: string): string | null;
	/** Closes the file being recorded, so what has just happened can be seen. */
	cut(camera: string): Promise<void>;
	warnings(): RecordingWarning[];
}
interface Entrance {
	/** The only name it answers by, always in HTTPS. */
	name: string;
	/** Seconds the cookie lasts. */
	maxAge: number;
	watchers: number;
	highPerDevice: number;
	filesPerDevice: number;
	/** Milliseconds between closing the file being recorded of a camera and doing it again. */
	cutEvery: number;
}
/** The video inside the house, without going through the internet. */
export interface Direct {
	data?: {
		attach(
			device: string,
			request: { id: number; peer?: string; offer?: string },
			callbacks: {
				open(): void;
				close(): void;
				answer(peer: string, sdp: string): void;
			},
		): { send(part: string | Buffer): void; end(): void };
	};
	ready(): boolean;
	/** What may be told to go2rtc of this offer, or null when it asks for something else. */
	cleanOffer(sdp: string): string | null;
	/** Null when the phone would have nowhere to call. */
	admit(answer: string): Promise<{ answer: string; end(): void } | null>;
}
interface Dependencies {
	access: Access;
	/** Only the cameras the user chose to share with this device. */
	cameras(device: StoredDevice): SharedCamera[];
	layouts(allowed: SharedCamera[]): RemoteLayout[];
	isLocked(): boolean;
	changed(): void;
	bridgeUrl(): string;
	hostname?(): string | null;
	admit?: Admit;
	recordings?: Recordings;
	/** Moving and speaking, only for the devices with that permission. */
	control?: Control;
	/** For who comes from the internet, through the server in the cloud. Without it, the rules of the local network. */
	entrance?: Entrance;
	direct?: Direct;
	/** The page in the local network, for who comes from the internet. */
	local?(): string | null;
	assets: Record<string, { type: string; body: string | Buffer }>;
}
interface Stream {
	deviceId: string;
	cameraId: string;
	high: boolean;
	/** Only keeps the access: the video goes another way. */
	direct: boolean;
	client: WebSocket;
	alive: boolean;
	close(): void;
}

/** A camera being moved, or spoken through, by a device. */
interface Controlled {
	deviceId: string;
	cameraId: string;
	client: WebSocket;
	alive: boolean;
	close(): void;
}

// go2rtc's socket also accepts WebRTC offers and other commands. Only these two get through.
const requestSchema = z.union([
	z.strictObject({ type: z.literal("mse"), value: z.string().regex(/^[\w.,-]{1,400}$/) }),
	z.strictObject({ type: z.literal("mjpeg") }),
]);

/** Only through the way that leaves nothing else pass. */
const dataSchema = z.strictObject({
	id: z.number().int().min(0).max(1023),
	peer: z.uuid().optional(),
	offer: z.string().optional(),
});
const offerSchema = z.strictObject({ type: z.literal("webrtc/offer"), value: z.string() });

/** Of what go2rtc writes, a device only learns the format and the cause of a failure: the words may have addresses. */
function forDevice(text: string): string | null {
	let said: { type?: unknown; value?: unknown };
	try {
		said = JSON.parse(text);
	} catch {
		return null;
	}
	const { type, value } = said;
	if (type === "mse" || type === "mjpeg") return JSON.stringify({ type, value });
	if (type !== "error") return null;
	// The page needs to know which of its requests failed.
	const mode = /^(mse|mjpeg)\b/.exec(String(value))?.[0] ?? "mse";
	return JSON.stringify({ type, value: `${mode}: ${classifyFailure(String(value))}` });
}

export const HEADERS = {
	"Cache-Control": "no-store",
	"Content-Security-Policy":
		"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
	"X-Frame-Options": "DENY",
};

function deviceName(agent = ""): string {
	if (/TV|Tizen|Web0S|BRAVIA|CrKey/i.test(agent)) return "TV";
	if (/iPhone/.test(agent)) return "iPhone";
	if (/iPad/.test(agent)) return "iPad";
	if (/Android/.test(agent)) return "Android";
	if (/Windows/.test(agent)) return "Windows";
	if (/Macintosh/.test(agent)) return "Mac";
	if (/Linux/.test(agent)) return "Linux";
	return t("Aparelho");
}

/** What changes between the two ways in. */
interface Rules {
	knows(request: IncomingMessage): boolean;
	/** The answer to who calls it by another name. */
	stranger: number;
	scheme: "http" | "https";
	address(request: IncomingMessage): string;
	cookie: { name: string; end: string };
	watchers: number;
	highPerDevice: number;
	mayReplay(device: StoredDevice): boolean;
	/** From the internet the recordings use the same upload as the live video, so they take a place too. */
	filesTakePlace: boolean;
	filesPerDevice: number;
	cutEvery: number;
}
const localRules = (hostname?: () => string | null): Rules => ({
	knows(request) {
		const host = request.headers.host?.toLowerCase();
		const port = request.socket.localPort;
		const address = request.socket.localAddress?.replace(/^::ffff:/i, "");
		const name = hostname?.();
		return (!!address && host === `${address}:${port}`) ||
			(address === "127.0.0.1" && host === `localhost:${port}`) ||
			(!!name && (host === `${name}:${port}` || host === `${name}.:${port}`));
	},
	stranger: 403,
	scheme: "http",
	address: (request) => request.socket.remoteAddress ?? "",
	cookie: { name: "mlc", end: `Max-Age=${30 * 24 * 60 * 60}` },
	watchers: MAX_WATCHERS,
	highPerDevice: MAX_STREAMS_PER_DEVICE,
	mayReplay: ({ recordings }) => recordings !== false,
	filesTakePlace: false,
	filesPerDevice: MAX_FILES_PER_DEVICE,
	cutEvery: 0,
});
const entranceRules = ({ name, maxAge, watchers, highPerDevice, filesPerDevice, cutEvery }: Entrance): Rules => ({
	knows: (request) => request.headers.host?.toLowerCase() === name,
	stranger: 421,
	scheme: "https",
	// Only for the limits and to show in the list: nobody gets in because of it.
	address(request) {
		const address = String(request.headers["x-real-ip"] ?? "");
		return isIP(address) ? address : "";
	},
	cookie: { name: "__Host-mlc", end: `Max-Age=${maxAge}; Secure` },
	watchers,
	highPerDevice,
	// Absent is no: the phones granted before this existed go on only live.
	mayReplay: ({ recordings }) => recordings === true,
	filesTakePlace: true,
	filesPerDevice,
	cutEvery,
});

async function readBody(request: IncomingMessage) {
	let body = "";
	for await (const chunk of request) {
		body += chunk;
		if (body.length > 1024) throw new Error(t("Pedido grande demais."));
	}
	return body;
}

/**
 * Access for other devices. This is the only thing the app ever exposes to the network: it serves a fixed page,
 * the names of the shared cameras and layouts and the video, relayed from go2rtc. It is view-only, except for the
 * devices with the `control` permission, which may also move the cameras and, in HTTPS, speak through them.
 */
export function createRemoteServer(deps: Dependencies) {
	const streams = new Set<Stream>();
	const controls = new Set<Controlled>();
	/** Only the page that comes by HTTPS ever asks for the microphone. */
	const headers = { ...HEADERS, "Permissions-Policy": `camera=(), geolocation=(), microphone=${deps.entrance ? "(self)" : "()"}` };
	/** Recorded files on their way to a device. */
	const files = new Set<{ deviceId: string; cameraId: string; response: ServerResponse }>();
	/** When the file being recorded of each camera was last closed by a device. */
	const cuts = new Map<string, number>();
	const rules = deps.entrance ? entranceRules(deps.entrance) : localRules(deps.hostname);
	const tokenPattern = new RegExp(`(?:^|;\\s*)${rules.cookie.name}=([\\w-]{43})(?:;|$)`);
	const sameOrigin = ({ headers }: IncomingMessage) => !!headers.host && headers.origin === `${rules.scheme}://${headers.host}`;
	const watchers = () => new Set([...streams].map((stream) => stream.deviceId));
	/** Whether others already hold every place. */
	function full(deviceId: string) {
		const active = watchers();
		if (rules.filesTakePlace) for (const file of files) active.add(file.deviceId);
		return !active.has(deviceId) && active.size >= rules.watchers;
	}

	function authorize(request: IncomingMessage) {
		const token = tokenPattern.exec(request.headers.cookie ?? "")?.[1];
		const device = token ? deps.access.device(token, rules.address(request)) : null;
		return token && device ? { device, token } : null;
	}
	const cookie = (token: string) =>
		`${rules.cookie.name}=${token}; Path=/; HttpOnly; SameSite=Strict; ${rules.cookie.end}`;

	/** The answer never says where a file is, and nothing here changes the cameras or the recordings. */
	async function replay(request: IncomingMessage, response: ServerResponse, recordings: Recordings, send: (status: number, body?: string, headers?: object) => void) {
		if (request.method !== "GET") return send(405);
		const session = authorize(request);
		if (!session) return send(401);
		if (deps.isLocked()) return send(423);
		if (!rules.mayReplay(session.device)) return send(403);
		const { pathname, searchParams } = new URL(request.url ?? "", "http://local");
		const camera = deps.cameras(session.device).find(({ id }) => id === searchParams.get("camera"));
		if (!camera) return send(404);
		if (pathname === "/gravacao") {
			// From the internet, a recording is watched in the page. Opened as an address, the browser would keep it.
			if (deps.entrance && request.headers["sec-fetch-mode"] === "navigate") return send(403);
			const file = recordings.find(camera.id, searchParams.get("arquivo") ?? "");
			if (!file) return send(404);
			if (rules.filesTakePlace && full(session.device.id)) return send(503);
			const entry = { deviceId: session.device.id, cameraId: camera.id, response };
			const own = [...files].filter(({ deviceId }) => deviceId === entry.deviceId);
			if (own.length >= rules.filesPerDevice) {
				if (!deps.entrance) return send(503);
				// A phone that changes network leaves its files behind, and nobody is told. The oldest gives its place.
				files.delete(own[0]);
				own[0].response.destroy();
			}
			files.add(entry);
			response.setTimeout(FILE_SILENCE, () => response.destroy());
			try {
				await sendFile(request, response, file, headers);
			} finally {
				files.delete(entry);
			}
			return;
		}
		const day = z.string().regex(/^20\d\d-\d\d-\d\d$/).parse(searchParams.get("dia"));
		if (searchParams.get("agora") === "1" && Date.now() - (cuts.get(camera.id) ?? Number.NEGATIVE_INFINITY) >= rules.cutEvery) {
			cuts.set(camera.id, Date.now());
			await recordings.cut(camera.id);
			// It takes a moment, and the permission may be gone.
			const device = authorize(request)?.device;
			if (!device || !rules.mayReplay(device) || !deps.cameras(device).some(({ id }) => id === camera.id)) return send(403);
		}
		const { today, start, end, now, pieces, recordingFrom, oldest } = recordings.day(camera.id, day);
		const shown = pieces.map(({ file, from, to, video, audio }) => ({ file, from, to, video, audio }));
		return send(200, JSON.stringify({ day, today, start, end, now, pieces: shown, recordingFrom, oldest }), { "Content-Type": "application/json" });
	}

	async function handle(request: IncomingMessage, response: ServerResponse) {
		const send = (status: number, body: string | Buffer = "", more = {}) =>
			response.writeHead(status, { ...headers, ...more }).end(body);
		if (!rules.knows(request)) return send(rules.stranger);
		const path = (request.url ?? "").split("?")[0];
		if (path === "/api/pair") {
			if (request.method !== "POST") return send(405);
			if (!sameOrigin(request)) return send(403);
			const { code } = z.object({ code: z.string().max(32) }).parse(JSON.parse(await readBody(request)));
			const address = rules.address(request);
			if (deps.access.mustWait(address)) return send(429);
			const token = deps.access.redeem(
				code,
				deviceName(request.headers["user-agent"]),
				address,
			);
			if (!token) return send(403);
			deps.changed();
			return send(204, "", { "Set-Cookie": cookie(token) });
		}
		if (deps.recordings && (path === "/api/gravacoes" || path === "/gravacao")) return replay(request, response, deps.recordings, send);
		const asset = Object.hasOwn(deps.assets, path) ? deps.assets[path] : undefined;
		if (path !== "/api/state" && !asset) return send(404);
		if (request.method !== "GET") return send(405);
		if (asset) return send(200, asset.body, { "Content-Type": asset.type });
		const session = authorize(request);
		if (!session) return send(401);
		const locked = deps.isLocked();
		const allowed = locked ? [] : deps.cameras(session.device);
		const cameras = allowed.map(({ id, name, orientation }) => ({ id, name, ...orientation }));
		const recordings = !!deps.recordings && rules.mayReplay(session.device);
		const names = new Set(allowed.map(({ name }) => name));
		const warnings = recordings && !locked ? deps.recordings?.warnings().filter((warning) => warning.kind !== "camera" || names.has(warning.name)) : [];
		return send(
			200,
			JSON.stringify({
				locked,
				cameras,
				layouts: deps.layouts(allowed),
				recordings,
				control: !!deps.control && session.device.control === true,
				warnings,
				busy: full(session.device.id),
				dataVideo: deps.direct?.data ? true : undefined,
				direct: deps.direct?.ready() ?? false,
				local: deps.local?.(),
			}),
			{
				"Content-Type": "application/json",
				"Set-Cookie": cookie(session.token),
			},
		);
	}

	// Node looks for slow requests every 30 s, and a stranger could hold every place until then.
	const server = createServer(deps.entrance ? { connectionsCheckingInterval: 2000 } : {}, (request, response) => {
		handle(request, response).catch(() => {
			if (!response.headersSent) response.writeHead(400, headers);
			response.end();
		});
	});
	server.maxConnections = 100;
	server.headersTimeout = 10_000;
	server.requestTimeout = 10_000;
	if (deps.entrance) {
		// nginx keeps its connections for 60 s, and must be the one to close them.
		server.keepAliveTimeout = 75_000;
		// It keeps some of them open for each of its processes.
		server.maxConnections = 200;
	} else {
		// A port forwarded in the router by mistake must not open the cameras to the internet.
		server.on("connection", (socket) => {
			if (!isPrivateAddress(socket.remoteAddress)) socket.destroy();
		});
	}

	server.on("error", () => {}); // listen() reports its own failures

	const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
	const offers = new WebSocketServer({ noServer: true, maxPayload: 65_536 });
	server.on("upgrade", (request, socket: Duplex, head) => {
		socket.on("error", () => socket.destroy());
		try {
			upgrade(request, socket, head);
		} catch {
			socket.end("HTTP/1.1 500 Failed\r\nConnection: close\r\n\r\n");
		}
	});
	function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
		const refuse = (status: number): void => {
			socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\n\r\n`);
		};
		// Anyone in the network can get here: a bad address must not throw.
		if (!URL.canParse(request.url ?? "", "http://local")) return refuse(400);
		const { pathname, searchParams } = new URL(request.url ?? "", "http://local");
		if (pathname !== "/ws" && !(pathname === "/control" && deps.control)) return refuse(404);
		if (!rules.knows(request)) return refuse(rules.stranger);
		if (!sameOrigin(request)) return refuse(403);
		const session = authorize(request);
		if (!session) return refuse(401);
		if (deps.isLocked()) return refuse(423);
		const camera = deps.cameras(session.device).find((entry) => entry.id === searchParams.get("camera"));
		if (!camera) return refuse(404);
		if (pathname === "/control") {
			if (session.device.control !== true) return refuse(403);
			if (!budgetOf(session.device.id).orders.spend(OPENING)) return refuse(429);
			const own = [...controls].filter(({ deviceId }) => deviceId === session.device.id);
			// A phone that changes network leaves one behind, and it must not go on moving the camera.
			if (own.length >= MAX_CONTROLS_PER_DEVICE) own[0].close();
			if (controls.size >= MAX_CONTROLS) return refuse(503);
			return sockets.handleUpgrade(request, socket, head, (client) => command(client, session.device.id, camera));
		}
		const formats = searchParams.get("formats");
		const first = formats === null ? null : requestSchema.safeParse({ type: "mse", value: formats });
		if (first && !first.success) return refuse(400);
		const data = searchParams.get("path") === "data";
		if (data && (!deps.direct?.data || !first?.success)) return refuse(400);
		const direct = data || searchParams.get("path") === "direct";
		if (direct && !deps.direct?.ready()) return refuse(404);
		const own = [...streams].filter((stream) => stream.deviceId === session.device.id && stream.direct === direct);
		if (full(session.device.id)) return refuse(503);
		const high = searchParams.get("quality") === "high";
		// One that is saying goodbye no longer counts: changing cameras opens the next at the same time.
		const inHigh = own.filter((stream) => stream.high && stream.client.readyState === WebSocket.OPEN);
		const crowded = high && !direct && inHigh.length >= rules.highPerDevice ? inHigh : own.length >= MAX_STREAMS_PER_DEVICE ? own : [];
		if (crowded.length) {
			// A phone that changes network leaves its video behind, and comes back for the same camera.
			const lost = crowded.find((stream) => stream.cameraId === camera.id);
			if (!lost) return refuse(503);
			lost.close();
		}
		if (direct) return offers.handleUpgrade(request, socket, head, (client) => relay(client, session.device.id, camera, high, null, data ? first?.data : undefined));
		sockets.handleUpgrade(request, socket, head, (client) => relay(client, session.device.id, camera, high, first?.data));
	}

	/** Of the device and not of the connection, or opening another would start it again. */
	const budgets = new Map<string, { orders: ReturnType<typeof createBudget>; sounds: ReturnType<typeof createBudget> }>();
	function budgetOf(deviceId: string) {
		const budget = budgets.get(deviceId) ?? { orders: createBudget(ORDERS.perSecond, ORDERS.atOnce), sounds: createBudget(SOUNDS.perSecond, SOUNDS.atOnce) };
		budgets.set(deviceId, budget);
		return budget;
	}

	function command(client: WebSocket, deviceId: string, camera: SharedCamera) {
		let session: ControlSession | undefined;
		const entry: Controlled = {
			deviceId,
			cameraId: camera.id,
			client,
			alive: true,
			close() {
				if (!controls.delete(entry)) return;
				// First the camera and the sound: nothing else matters if they go on.
				session?.end();
				client.terminate();
			},
		};
		controls.add(entry);
		client.on("pong", () => {
			entry.alive = true;
		});
		client.on("close", entry.close);
		client.on("error", entry.close);
		const budget = budgetOf(deviceId);
		session = deps.control?.open(camera, (message) => (client.bufferedAmount > MAX_UNREAD ? entry.close() : client.send(JSON.stringify(message))));
		client.on("message", (data, binary) => {
			if (!controls.has(entry)) return;
			if (!(binary ? budget.sounds : budget.orders).spend()) return entry.close();
			if (binary) session?.sound(data as Buffer);
			else if (!session?.hear(String(data))) entry.close();
		});
	}

	function relay(client: WebSocket, deviceId: string, camera: SharedCamera, high: boolean, first?: z.infer<typeof requestSchema> | null, video?: z.infer<typeof requestSchema>) {
		/** Null: this one only arranges the video, which goes straight through the network of the house. */
		const direct = first === null ? deps.direct : undefined;
		let route: { end(): void } | null = null;
		let channel: { send(part: string | Buffer): void; end(): void } | undefined;
		let requests = first ? 1 : 0;
		const stream: Stream = {
			deviceId,
			cameraId: camera.id,
			high,
			direct: !!direct,
			client,
			alive: true,
			close() {
				if (!streams.delete(stream)) return;
				client.terminate();
				upstream?.close();
				channel?.end();
				route?.end();
				deps.changed();
			},
		};
		streams.add(stream);
		client.on("pong", () => {
			stream.alive = true;
		});
		client.on("message", (data, binary) => {
			if (video) {
				if (binary || channel || !direct?.data) return stream.close();
				try {
					channel = direct.data.attach(deviceId, dataSchema.parse(JSON.parse(String(data))), {
						open() {
							if (!streams.has(stream) || upstream) return;
							upstream = start();
							upstream.send(JSON.stringify(video));
						},
						close: stream.close,
						answer(peer, sdp) {
							client.send(JSON.stringify({ peer, sdp }));
						},
					});
				} catch {
					stream.close();
				}
				return;
			}
			if (binary || requests >= (direct ? 1 : MAX_REQUESTS)) return;
			let text: string;
			try {
				const asked = (direct ? offerSchema : requestSchema).parse(JSON.parse(String(data)));
				if (asked.type === "webrtc/offer") {
					const offer = direct?.cleanOffer(asked.value);
					if (!offer) return stream.close();
					asked.value = offer;
				}
				text = JSON.stringify(asked);
			} catch {
				return;
			}
			requests++;
			upstream?.send(text);
		});
		/** Of what go2rtc says, only the answer matters, and with another address. */
		async function arrange(way: Direct, data: string | Buffer) {
			const { type, value } = typeof data === "string" ? (JSON.parse(data) as { type?: string; value?: unknown }) : {};
			if (type === "error") return client.send(JSON.stringify({ type, value: `webrtc: ${classifyFailure(String(value))}` }));
			if (type !== "webrtc/answer") return;
			const admitted = await way.admit(String(value));
			if (!admitted) return stream.close();
			if (!streams.has(stream)) return admitted.end();
			route = admitted;
			client.send(JSON.stringify({ type, value: admitted.answer }));
		}
		const repair = createHeaderRepair();
		const start = () =>
			openUpstream({
				bridgeUrl: deps.bridgeUrl(),
				stream: high ? camera.highStreamName : camera.lowStreamName,
				admit: deps.admit,
				message(received) {
					if (direct && !channel) return void arrange(direct, received).catch(stream.close);
					const data = typeof received === "string" ? forDevice(received) : received;
					if (data === null) return;
					if (channel) {
						for (const part of repair(data)) channel.send(part);
						return;
					}
					// A device that can't keep up would pile the video up in memory.
					if (client.bufferedAmount > MAX_BACKLOG) stream.close();
					else for (const part of repair(data)) client.send(part);
				},
				close: stream.close,
			});
		let upstream = video ? undefined : start();
		if (first) upstream?.send(JSON.stringify(first));
		client.on("close", stream.close);
		client.on("error", stream.close);
		deps.changed();
	}

	return {
		/** Tries each port in order and returns the one in use. */
		async listen(ports: number[], host = "0.0.0.0"): Promise<number> {
			for (const port of ports) {
				try {
					await new Promise<void>((resolve, reject) => {
						server.once("error", reject);
						server.listen(port, host, () => {
							server.off("error", reject);
							resolve();
						});
					});
					return (server.address() as AddressInfo).port;
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code !== PORT_BUSY) throw error;
				}
			}
			throw new Error(t("Nenhuma porta disponível."));
		},
		/** In a Unix socket, where only who may open it arrives. */
		async listenAt(socket: string): Promise<void> {
			await new Promise<void>((resolve, reject) => {
				server.once("error", reject);
				server.listen(socket, () => {
					server.off("error", reject);
					resolve();
				});
			});
		},
		/** Devices watching right now. */
		watching: () => watchers().size,
		isWatching: (deviceId: string) => watchers().has(deviceId) || [...files].some((file) => file.deviceId === deviceId),
		/** Ends the video of anyone who lost access, and renews who is still watching. */
		sweep() {
			for (const id of watchers()) deps.access.touch(id);
			const allowed = new Map(
				deps.isLocked()
					? []
					: deps.access.list().map((device) => [device.id, new Set(deps.cameras(device).map(({ id }) => id))]),
			);
			for (const stream of [...streams])
				if (!allowed.get(stream.deviceId)?.has(stream.cameraId)) stream.close();
			const controllers = new Set(deps.access.list().filter(({ control }) => control === true).map(({ id }) => id));
			for (const entry of [...controls])
				if (!controllers.has(entry.deviceId) || !allowed.get(entry.deviceId)?.has(entry.cameraId)) entry.close();
			for (const [id, { orders, sounds }] of budgets) if (orders.full() && sounds.full()) budgets.delete(id);
			const denied = new Set(deps.access.list().filter((device) => !rules.mayReplay(device)).map(({ id }) => id));
			for (const file of [...files])
				if (denied.has(file.deviceId) || !allowed.get(file.deviceId)?.has(file.cameraId)) {
					files.delete(file);
					file.response.destroy();
				}
		},
		/** A device that vanished from the network never closes its connection. Call it every few seconds. */
		heartbeat() {
			for (const stream of [...streams, ...controls]) {
				if (!stream.alive) {
					stream.close();
					continue;
				}
				stream.alive = false;
				stream.client.ping();
			}
		},
		async close() {
			for (const stream of [...controls, ...streams]) stream.close();
			if (!server.listening) return;
			await new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			});
		},
	};
}
export type RemoteServer = ReturnType<typeof createRemoteServer>;
