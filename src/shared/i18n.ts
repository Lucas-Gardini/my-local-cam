import { en } from "./en";

export type Language = "pt" | "en";
/** Every text of the interface. One without an English version does not compile. */
export type Text = keyof typeof en;

/** In a page, the preload already knows it. The main process calls `setLanguage` before any window. */
let language: Language =
	(globalThis as { myLocalCam?: { language?: Language } }).myLocalCam?.language ?? "pt";

export const getLanguage = () => language;
export function setLanguage(next: Language): void {
	language = next;
}
/** For dates and numbers. */
export const locale = () => (language === "pt" ? "pt-BR" : "en-US");

/** Portuguese, or English for every other language. */
export const systemLanguage = (system: string): Language => (/^pt\b/i.test(system) ? "pt" : "en");

/** In the main process, never call it while a module loads: the language is not known yet. */
export function t(text: Text, ...values: (string | number)[]): string {
	const translated: string = language === "en" ? en[text] : text;
	return values.length ? translated.replace(/\{(\d)\}/g, (_, index) => String(values[Number(index)])) : translated;
}
