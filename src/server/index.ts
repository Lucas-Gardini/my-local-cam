import path from "node:path";
import { SERVER_PORT } from "../main/wire";
import { runCommand } from "./cli";
import { type Places, startService } from "./service";

const { env } = process;
const data = env.MYLOCALCAM_DATA ?? "/var/lib/mylocalcam";
const places: Places = {
	data,
	resources: env.MYLOCALCAM_RESOURCES ?? path.join(import.meta.dirname, "resources"),
	address: env.MYLOCALCAM_ADDRESS,
	port: Number(env.MYLOCALCAM_PORT) || SERVER_PORT,
	directPort: Number(env.MYLOCALCAM_DIRECT_PORT) || 8391,
	control: env.MYLOCALCAM_CONTROL ?? "/run/mylocalcam/control.sock",
	upgrade: {
		socket: env.MYLOCALCAM_UPGRADE_SOCKET ?? "/run/mylocalcam-server-upgrade.sock",
		file: env.MYLOCALCAM_UPGRADE_STATE ?? "/var/lib/mylocalcam-server-upgrade/state.json",
	},
};

const typed = process.argv.slice(2);
if (typed[0] === "service") {
	const service = await startService(places).catch((error: Error) => {
		console.error(error.message);
		process.exit(1);
	});
	for (const signal of ["SIGTERM", "SIGINT"] as const)
		process.on(signal, () => void service.stop().finally(() => process.exit(0)));
} else {
	try {
		console.log(await runCommand(typed, places));
	} catch (error) {
		console.error((error as Error).message);
		process.exitCode = 1;
	}
}
