import path from "node:path";
import { SERVER_PORT } from "../main/wire";
import { runCommand } from "./cli";
import { type Places, startService } from "./service";

const { env } = process;
const data = env.MYLOCALCAM_DADOS ?? "/var/lib/mylocalcam";
const places: Places = {
	data,
	resources: env.MYLOCALCAM_RECURSOS ?? path.join(import.meta.dirname, "recursos"),
	disks: env.MYLOCALCAM_DISCOS ?? "/srv/mylocalcam",
	address: env.MYLOCALCAM_ENDERECO,
	port: Number(env.MYLOCALCAM_PORTA) || SERVER_PORT,
	control: env.MYLOCALCAM_CONTROLE ?? "/run/mylocalcam/controle.sock",
};

const typed = process.argv.slice(2);
if (typed[0] === "servico") {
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
