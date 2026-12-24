import type { EngineUse } from "./gpuLoad";

const MORE_DATA = 0x800007d2;
const FORMAT_DOUBLE = 0x200;

/**
 * Reads the per-process GPU counters Windows already keeps, in-process: spawning a tool for
 * each reading costs hundreds of milliseconds. The first reading is null, as a rate needs two.
 */
export async function openGpuCounter(): Promise<() => EngineUse[] | null> {
	const { default: koffi } = await import("koffi");
	const pdh = koffi.load("pdh.dll");
	const open = pdh.func("uint32_t __stdcall PdhOpenQueryW(void *source, uintptr_t user, _Out_ void **query)");
	const add = pdh.func(
		"uint32_t __stdcall PdhAddEnglishCounterW(void *query, const char16_t *path, uintptr_t user, _Out_ void **counter)",
	);
	const collect = pdh.func("uint32_t __stdcall PdhCollectQueryData(void *query)");
	const read = pdh.func(
		"uint32_t __stdcall PdhGetFormattedCounterArrayW(void *counter, uint32_t format, _Inout_ uint32_t *size, _Out_ uint32_t *count, _Out_ void *items)",
	);
	const Item = koffi.struct({ name: "const char16_t *", status: "uint32_t", value: "double" });

	const query = [null];
	const counter = [null];
	if (open(null, 0, query)) throw new Error("PDH indisponível");
	if (add(query[0], "\\GPU Engine(*engtype_3D)\\Utilization Percentage", 0, counter))
		throw new Error("Contador da placa indisponível");

	return () => {
		if (collect(query[0])) return null;
		const size = [0];
		const count = [0];
		if (read(counter[0], FORMAT_DOUBLE, size, count, null) !== MORE_DATA) return null;
		const items = Buffer.alloc(size[0]);
		if (read(counter[0], FORMAT_DOUBLE, size, count, items)) return null;
		// Status 0 and 1 are valid data. Processes that just started have none yet.
		return (koffi.decode(items, koffi.array(Item, count[0])) as (EngineUse & { status: number })[]).filter(
			({ status }) => status <= 1,
		);
	};
}
