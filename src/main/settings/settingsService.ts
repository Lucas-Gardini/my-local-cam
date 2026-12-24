import { app } from "electron";
import type { AppPreferences, UpdatePreferencesInput } from "@shared/settings.types";
import { gpuMonitor } from "../gpuMonitor";
import { applicationStore } from "../storage/applicationStore";
import { setLinuxAutostart } from "./linuxAutostart";
import { hashPassword, verifyPassword } from "./passwordService";

function toPreferences(): AppPreferences {
	const settings = applicationStore.getSettings();
	return {
		autostart: settings.autostart,
		theme: settings.theme ?? "dark",
		adaptive: settings.adaptive ?? false,
		idleMinutes: settings.idleMinutes ?? 0,
		defaultQuality: settings.defaultQuality,
		hasUnlockPassword: settings.unlockPasswordHash !== null,
		gpuReadable: gpuMonitor.readable(),
		gpuBusy: gpuMonitor.busy(),
	};
}

function setAutostart(enabled: boolean): void {
	if (process.platform === "linux") setLinuxAutostart(enabled);
	else app.setLoginItemSettings({ openAtLogin: enabled });
}

/** Keeps the OS login-item registration in sync with the stored preference — call once at boot. */
export function syncAutostart(): void {
	setAutostart(applicationStore.getSettings().autostart);
}

export function getPreferences(): AppPreferences {
	return toPreferences();
}

export function updatePreferences(input: UpdatePreferencesInput): AppPreferences {
	const current = applicationStore.getSettings();
	const updated = {
		...current,
		...input,
		...(input.autostart !== undefined ? { autostart: input.autostart } : {}),
		...(input.defaultQuality !== undefined ? { defaultQuality: input.defaultQuality } : {}),
	};
	applicationStore.setSettings(updated);

	if (input.autostart !== undefined) {
		setAutostart(updated.autostart);
	}

	return toPreferences();
}

export function setUnlockPassword(password: string | null): void {
	const current = applicationStore.getSettings();
	applicationStore.setSettings({
		...current,
		unlockPasswordHash: password === null ? null : hashPassword(password),
		idleMinutes: password === null || !current.unlockPasswordHash ? 0 : current.idleMinutes,
	});
}

export function verifyUnlockPassword(password: string): boolean {
	const { unlockPasswordHash } = applicationStore.getSettings();
	if (!unlockPasswordHash) return false;
	return verifyPassword(password, unlockPasswordHash);
}
