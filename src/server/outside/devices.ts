import { type Access, createAccess, DAY, type StoredDevice } from "../../main/remote/access";

interface Dependencies {
	read(): StoredDevice[];
	write(list: StoredDevice[]): void;
	now(): number;
}

/** By name or ID. Two phones may have the same name, and removing the wrong one would leave the other inside. */
export function findDevice<T extends { id: string; name: string }>(devices: T[], typed: string): T {
	const key = typed.trim().toLocaleLowerCase();
	const found = devices.filter(({ id, name }) => id === typed || name.toLocaleLowerCase() === key);
	if (!found.length) throw new Error(`No device named ${typed}.`);
	if (found.length > 1) throw new Error(`More than one device is named ${typed}. Use its ID: ${found.map(({ id }) => id).join(", ")}`);
	return found[0];
}

/** The phones that may come from the internet, apart from the devices of the local network. */
export const openOutsideDevices = (deps: Dependencies): Access =>
	createAccess({
		...deps,
		validity: 14 * DAY,
		codeValidity: 10 * 60_000,
		// Anyone in the world may try: that must not cost the code to who received it.
		triesPerCode: Number.POSITIVE_INFINITY,
		keepAddress: true,
	});
