import { beforeEach, expect, it, vi } from "vitest";
import { outsideAssets, pageAssets } from "../src/main/remote/assets";
// @ts-expect-error plain script of the remote page
import { ask as askHouse } from "../src/main/remote/page/dom.js";

const ORIGIN = "https://cameras.exemplo.com";
const source = String(outsideAssets["/worker.js"].body);
type Handler = (event: Record<string, unknown>) => void;
let handlers: Record<string, Handler>;
let stored: Map<string, Map<string, string>>;
let network: ReturnType<typeof vi.fn<(request: unknown) => Promise<string>>>;
beforeEach(() => {
	handlers = {};
	stored = new Map();
	network = vi.fn(async () => "network");
	const caches = {
		async open(name: string) {
			const files = stored.get(name) ?? new Map<string, string>();
			stored.set(name, files);
			return {
				addAll: async (list: string[]) => list.forEach((file) => files.set(file, `kept ${file}`)),
				match: async (file: string) => files.get(file),
			};
		},
		keys: async () => [...stored.keys()],
		delete: async (name: string) => stored.delete(name),
	};
	const self = { location: new URL(ORIGIN), addEventListener: (name: string, run: Handler) => (handlers[name] = run), skipWaiting() {}, clients: { claim() {} } };
	new Function("self", "caches", "fetch", source)(self, caches, network);
});
async function run(name: string) {
	let done: Promise<unknown> = Promise.resolve();
	handlers[name]({ waitUntil: (work: Promise<unknown>) => (done = work) });
	await done;
}
/** Undefined when the worker leaves it to the browser. */
async function ask(url: string, mode = "cors") {
	let answer: Promise<string> | undefined;
	handlers.fetch({ request: { url: `${ORIGIN}${url}`, mode, method: "GET" }, respondWith: (value: Promise<string>) => (answer = value) });
	return answer;
}

it("opens the page at once, without asking the house", async () => {
	await run("install");
	expect(await ask("/", "navigate")).toBe("kept /");
	expect(await ask("/app.js")).toBe("kept /app.js");
	expect(network).not.toHaveBeenCalled();
});
it("goes to the network when the browser has thrown away what was kept", async () => {
	expect(await ask("/app.js")).toBe("network");
});
it("keeps the whole page, always of the same version, and nothing else", async () => {
	stored.set("page-old", new Map([["/app.js", "old"]]));
	await run("install");
	await run("activate");
	expect([...stored.keys()]).toHaveLength(1);
	const [files] = stored.values();
	expect([...files.keys()].toSorted()).toEqual(Object.keys(pageAssets).filter((file) => !/icon|manifest/.test(file)).toSorted());
	expect(source).not.toMatch(/VERSION|PAGE_FILES/);
});
it("never answers for the cameras", async () => {
	await run("install");
	for (const url of ["/api/state", "/api/pair", "/ws?camera=a", "/worker.js", "/gravacao", "/gravacao?camera=a&arquivo=b.mp4", "/api/gravacoes?camera=a&dia=2027-01-01"]) expect(await ask(url), url).toBeUndefined();
	expect(await ask("/api/state", "navigate")).toBeUndefined();
	expect(network).not.toHaveBeenCalled();
});
it("does not exist in the local network", () => {
	for (const file of Object.keys(outsideAssets)) expect(pageAssets).not.toHaveProperty([file]);
});
it("the page does not wait forever for a house that hangs", async () => {
	vi.useFakeTimers();
	vi.stubGlobal("fetch", (_url: string, { signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))));
	const answer = askHouse("/api/state").catch((error: Error) => error.message);
	await vi.advanceTimersByTimeAsync(15_000);
	expect(await answer).toBe("aborted");
	vi.unstubAllGlobals();
	vi.useRealTimers();
});
