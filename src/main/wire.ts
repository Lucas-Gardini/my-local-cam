/** Between the app and the recording server. Raise it with any change that the other side would not understand. */
export const PROTOCOL = 1;

/** Chosen among the free ones, next to the remote access. */
export const SERVER_PORT = 8390;

type Bytes = { $bytes: string };
const isBytes = (value: unknown): value is Bytes =>
	typeof value === "object" && value !== null && typeof (value as Bytes).$bytes === "string" && Object.keys(value).length === 1;

/** JSON, and also the pictures of a connection test. */
export function encodeWire(message: unknown): string {
	return JSON.stringify(message, (_key, value) =>
		value instanceof Uint8Array ? ({ $bytes: Buffer.from(value).toString("base64") } satisfies Bytes) : value,
	);
}
export function decodeWire(text: string): unknown {
	return JSON.parse(text, (_key, value) => (isBytes(value) ? new Uint8Array(Buffer.from(value.$bytes, "base64")) : value));
}
/** JSON turns what is absent into null, which is not the same as not asking. */
export function trimArguments(args: unknown[]): unknown[] {
	let length = args.length;
	while (length && args[length - 1] === undefined) length--;
	return args.slice(0, length);
}
