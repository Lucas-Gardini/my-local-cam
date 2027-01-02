import type { UpgradeProgress } from "@shared/server.types";
import { VERSION } from "@shared/versions";
import { z } from "zod";
import { readIfAny } from "./files";

const version = z.string().regex(VERSION);
const recovery = { previous: version.optional(), reverting: z.boolean().optional() };
const stateSchema = z.union([
	z.object({ state: z.enum(["downloading", "installing", "done"]), version, ...recovery, at: z.number() }),
	z.object({
		state: z.literal("failed"),
		version,
		reason: z.enum(["offline", "origin", "space", "refused", "install", "reverted", "broken", "held", "interrupted", "unanswered"]),
		...recovery, at: z.number(),
	}),
]);

/** What the program that installs left written. */
export function readUpgradeState(file: string): (UpgradeProgress & { at: number; previous?: string; reverting?: boolean }) | null {
	try {
		return stateSchema.parse(JSON.parse(readIfAny(file)?.toString("utf8") ?? "null"));
	} catch {
		return null;
	}
}
