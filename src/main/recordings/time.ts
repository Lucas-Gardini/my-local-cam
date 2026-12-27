/**
 * A DVR writes its own clock, with no time zone. The app never converts it: these are the seconds
 * of that same clock, so what appears on screen is what is burned in the picture.
 */
export function parseTime(text: string): number {
	const time = Date.parse(`${text.trim().replace(" ", "T")}Z`) / 1000;
	if (!Number.isFinite(time)) throw new Error("Data inválida.");
	return time;
}
export const writeTime = (time: number) => new Date(time * 1000).toISOString().slice(0, 19).replace("T", " ");
