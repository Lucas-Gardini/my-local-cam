import type { Host, KeyStore } from "../../src/main/host";

/** Nothing on disk, and a cipher that hides nothing. */
export const memoryHost = (): Host => ({
	dataFolder: "",
	resourcesFolder: "resources",
	cipher: { encrypt: (text) => text, decrypt: (text) => text },
	openStore<T extends object>(defaults: T): KeyStore<T> {
		let store = structuredClone(defaults);
		return {
			get store() {
				return store;
			},
			set store(value) {
				store = structuredClone(value);
			},
			get: (key) => structuredClone(store[key]),
			set(key, value) {
				store = { ...store, [key]: structuredClone(value) };
			},
			onDidChange() {},
		};
	},
});
