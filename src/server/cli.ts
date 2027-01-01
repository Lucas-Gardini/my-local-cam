import { describeWarning } from "@shared/recordingWarnings";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { ask } from "./control";
import { FOLDER, ownFolder, parseSize } from "./recording/disks";
import type { Places, ServiceState } from "./service";
import { FAILURES } from "./texts";

const HELP = `Uso: mylocalcam-servidor <comando>

  estado                                      câmeras, discos, espaço e avisos
  importar <arquivo> [--sim]                  lê o backup exportado pelo app
  parear                                      mostra o código para conectar um computador
  computador listar
  computador remover <nome>                   ele deixa de ver e de mudar o servidor
  disco listar
  disco adicionar <pasta> [--limite 40GB]     passa a gravar no disco montado nesta pasta
  disco reserva <nome> [--desfazer]           só grava nele quando outro falhar
  disco remover <nome>                        deixa de usar; os vídeos continuam no disco
  camera <nome> [--disco <disco|automático>] [--som <ligado|desligado>]
`;
const FLAGS = ["sim", "desfazer"];
const VALUES = ["limite", "disco", "som"];

export function parseArguments(typed: string[]) {
	const words: string[] = [];
	const options: Record<string, string | true> = {};
	for (let index = 0; index < typed.length; index++) {
		const word = typed[index];
		if (!word.startsWith("--")) {
			words.push(word);
			continue;
		}
		const name = word.slice(2);
		if (FLAGS.includes(name)) options[name] = true;
		else if (!VALUES.includes(name)) throw new Error(`Opção desconhecida: ${word}.`);
		else {
			const value = typed[++index];
			if (value === undefined) throw new Error(`Falta o valor de ${word}.`);
			options[name] = value;
		}
	}
	return { words, options };
}

const two = (value: number) => String(value).padStart(2, "0");
const clock = (at: number) => `${two(new Date(at).getHours())}:${two(new Date(at).getMinutes())}`;
const date = (at: number) => `${two(new Date(at).getDate())}/${two(new Date(at).getMonth() + 1)} ${clock(at)}`;
const size = (bytes: number) => (bytes < 1024 ** 3 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${Math.round(bytes / 1024 ** 3)} GB`);
function kept(oldest: number | null, now: number): string {
	if (oldest === null) return "nada guardado";
	const days = Math.floor((now - oldest) / 86_400_000);
	if (days) return `${days} ${days === 1 ? "dia guardado" : "dias guardados"}`;
	const hours = Math.floor((now - oldest) / 3_600_000);
	return hours ? `${hours} h guardadas` : "menos de 1 h guardada";
}

function cameraLine(camera: ServiceState["cameras"][number], now: number): string {
	const { name, status, disk, audio, until, reason, oldest, lastFailure } = camera;
	const doing = {
		recording: `gravando em ${disk}, ${audio ? "com som" : "sem som"}`,
		paused: "pausada",
		opening: "conectando",
		"no-disk": "sem disco disponível",
		refused: `senha recusada, nova tentativa às ${clock(until ?? now)}`,
		failed: `sem gravar: ${reason ? FAILURES[reason] : "sem vídeo"}`,
	}[status];
	const failure = lastFailure ? `\n      última falha: ${date(lastFailure.at)}, ${FAILURES[lastFailure.reason]}` : "";
	return `  ${name}: ${doing} · ${kept(oldest, now)}${failure}`;
}
function diskLine({ name, reserve, limit, problem, space, used }: ServiceState["disks"][number]): string {
	const kind = [reserve ? "reserva" : "", limit ? `limite de ${size(limit)}` : ""].filter(Boolean).map((text) => ` (${text})`).join("");
	return `  ${name}${kind}: ${problem ?? `${size(used)} gravados, ${size(space?.free ?? 0)} livres`}`;
}
export function formatState({ version, bridge, warnings, disks, cameras }: ServiceState, now = Date.now()): string {
	return [
		`MyLocalCam servidor ${version}`,
		...(bridge === "ready" ? [] : ["O serviço de vídeo ainda não está pronto."]),
		"",
		"Câmeras",
		...(cameras.length ? cameras.map((camera) => cameraLine(camera, now)) : ["  nenhuma. Use: mylocalcam-servidor importar <arquivo>"]),
		"",
		"Discos",
		...(disks.length ? disks.map(diskLine) : ["  nenhum. Use: mylocalcam-servidor disco adicionar <pasta>"]),
		...(warnings.length ? ["", "Atenção", ...warnings.map((warning) => `  ${describeWarning(warning)}`)] : []),
	].join("\n");
}

async function question(text: string, hidden = false): Promise<string> {
	// Typed by a person, a password must not appear. From another program, it comes in a line.
	const output = new Writable({ write: (chunk, _encoding, done) => (hidden ? done() : process.stderr.write(chunk, () => done())) });
	if (process.stdin.isTTY) process.stderr.write(text);
	const reader = createInterface({ input: process.stdin, output, terminal: !!process.stdin.isTTY });
	const answer = await new Promise<string>((resolve) => {
		reader.once("line", resolve);
		reader.once("close", () => resolve(""));
	});
	reader.close();
	if (hidden && process.stdin.isTTY) process.stderr.write("\n");
	return answer;
}

/** The root of a new disk belongs to the administrator, and the service has no such powers. */
function giveFolder(folder: string, data: string) {
	if (process.platform !== "linux" || process.getuid?.() !== 0) return;
	const own = path.join(folder, FOLDER);
	if (!ownFolder(own)) throw new Error(`Já existe ${own} com outros arquivos. Mude o nome dela ou escolha outra pasta.`);
	if (!existsSync(own)) mkdirSync(own);
	const { uid, gid } = statSync(data);
	const { status } = spawnSync("chown", ["-R", "--no-dereference", `${uid}:${gid}`, own]);
	if (status !== 0) throw new Error("Não foi possível preparar a pasta do disco. Ele precisa estar em um formato do Linux, como ext4.");
}

export async function runCommand(typed: string[], places: Places): Promise<string> {
	const { words, options } = parseArguments(typed);
	const [command, ...rest] = words;
	const send = <T = unknown>(name: string, ...args: unknown[]) => ask<T>(places.control, name, args);
	const required = (index: number, what: string) => rest[index] ?? raise(`Informe ${what}.\n\n${HELP}`);

	if (command === "estado") return formatState(await send<ServiceState>("estado"));
	if (command === "importar") {
		const contents = readFileSync(required(0, "o arquivo do backup"), "utf8");
		const { cameras } = await send<ServiceState>("estado");
		if (cameras.length && !options.sim) {
			const answer = await question(`Substituir as ${cameras.length} câmeras deste servidor? As gravações continuam. [s/N] `);
			if (!/^s(im)?$/i.test(answer.trim())) return "Nada foi alterado.";
		}
		const isProtected = contents.includes('"mylocalcam-protected"');
		const password = isProtected ? await question("Senha do backup: ", true) : "";
		return `${await send("importar", contents, password)} câmeras importadas.`;
	}
	if (command === "parear")
		return `${await send("parear")}\n\nNo computador, abra o MyLocalCam em Configurações > Onde ficam as câmeras e cole o código.\nEle vale 5 minutos e uma vez.`;
	if (command === "computador") {
		if (rest[0] === "remover") {
			const name = rest.slice(1).join(" ") || raise("Informe o nome do computador.");
			await send("computador remover", name);
			return `Computador ${name} removido.`;
		}
		const { computers } = await send<ServiceState>("estado");
		return computers.map(({ name, connected }) => `  ${name}${connected ? ": conectado" : ""}`).join("\n") || "Nenhum computador conectado ainda. Use: mylocalcam-servidor parear";
	}
	if (command === "camera") {
		const disk = options.disco;
		const sound = options.som;
		if (disk === undefined && sound === undefined) raise(`Informe --disco ou --som.\n\n${HELP}`);
		if (sound !== undefined && sound !== "ligado" && sound !== "desligado") raise("Em --som, use ligado ou desligado.");
		const automatic = /^autom[aá]tico$/i.test(String(disk));
		const name = await send("camera", rest.join(" ") || raise("Informe o nome da câmera."), automatic ? null : (disk ?? false), sound === undefined ? null : sound === "ligado");
		return `Câmera ${name} alterada.`;
	}
	if (command === "disco") {
		const [action] = rest;
		if (action === "listar") return (await send<ServiceState>("estado")).disks.map(diskLine).join("\n") || "Nenhum disco.";
		if (action === "adicionar") {
			const folder = path.resolve(required(1, "a pasta do disco"));
			const limit = typeof options.limite === "string" ? parseSize(options.limite) : null;
			await send("disco conferir", folder, limit);
			giveFolder(folder, places.data);
			return `Disco ${await send("disco adicionar", folder, limit)} em uso.`;
		}
		const name = required(1, "o nome do disco");
		if (action === "reserva") {
			await send("disco reserva", name, !options.desfazer);
			return options.desfazer ? `Disco ${name} voltou ao uso normal.` : `Disco ${name} só será usado quando outro falhar.`;
		}
		if (action === "remover") {
			await send("disco remover", name);
			return `Disco ${name} fora de uso. Os vídeos continuam nele.`;
		}
	}
	return HELP;
}
function raise(message: string): never {
	throw new Error(message);
}
