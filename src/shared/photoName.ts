import { t } from "./i18n";
const two = (value: number) => String(value).padStart(2, "0");

/** `Garagem 2026-12-24 21-30-05.png`, valid on Windows and Linux. */
export function photoName(camera: string, date: Date): string {
	const clean = Array.from(
		camera
			// biome-ignore lint/suspicious/noControlCharactersInRegex: Windows refuses them
			.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ")
			.replace(/\s+/g, " ")
			.replace(/^[. ]+/, ""),
	)
		.slice(0, 80)
		.join("")
		.trim();
	const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
	const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join("-");
	return `${clean || t("Câmera")} ${day} ${time}.png`;
}
