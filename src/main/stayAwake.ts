import type { RemoteKeepAwake } from "@shared/remote.types";
import type { PanelPreferences } from "@shared/settings.types";

const minutes = (time: string) => {
	const [hour, minute] = time.split(":").map(Number);
	return hour * 60 + minute;
};

/** Whether it is between the two times. The interval may go past midnight. */
export function inside(from: string, to: string, now: Date): boolean {
	const [start, end, current] = [minutes(from), minutes(to), now.getHours() * 60 + now.getMinutes()];
	return start <= end ? current >= start && current < end : current >= start || current < end;
}

interface Situation {
	/** Ao vivo is on some screen. */
	watching: boolean;
	locked: boolean;
	now: Date;
}

/** The idle lock keeps counting: this only holds the screen, and stops as soon as the app locks. */
export function shouldStayAwake(
	{ keepAwake, sleepFrom, sleepTo }: Pick<PanelPreferences, "keepAwake" | "sleepFrom" | "sleepTo">,
	{ watching, locked, now }: Situation,
): boolean {
	return keepAwake && watching && !locked && !(sleepFrom && sleepTo && inside(sleepFrom, sleepTo, now));
}

/** For the devices of the remote access. Only the computer: the screen may turn off. */
export function shouldStayOn(mode: RemoteKeepAwake, { watching, onBattery }: { watching: boolean; onBattery: boolean }) {
	return watching && (mode === "always" || (mode === "plugged" && !onBattery));
}
