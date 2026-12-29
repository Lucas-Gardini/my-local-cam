import { setLanguage, systemLanguage } from "@shared/i18n";
import { app } from "electron";
import type { AppPreferences, UpdatePreferencesInput } from "@shared/settings.types";
import { gpuMonitor } from "../gpuMonitor";
import { canReadLinuxLock } from "../linuxScreenLock";
import { assertUnlocked } from "../ipc/guard";
import { captureShield } from "../screenCapture";
import { applicationStore } from "../storage/applicationStore";
import { setLinuxAutostart } from "./linuxAutostart";
import { hashPassword, verifyPassword } from "./passwordService";
import { createUnlockAttempts } from "./unlockAttempts";

const systemLockReadable = process.platform !== "linux" || canReadLinuxLock();

function toPreferences(): AppPreferences {
	const settings = applicationStore.getSettings();
	return {
		language: settings.language ?? null,
		autostart: settings.autostart,
		theme: settings.theme ?? "dark",
		adaptive: settings.adaptive ?? false,
		smallTilesInSd: settings.smallTilesInSd ?? true,
		photoFolder: settings.photoFolder ?? null,
		offlineAlerts: settings.offlineAlerts ?? { cameraIds: [], minutes: 2, back: false },
		panel: settings.panel ?? { fullscreen: false, layoutId: null, keepAwake: false, sleepFrom: null, sleepTo: null },
		reopenMonitors: settings.reopenMonitors ?? false,
		hideFromCapture: settings.hideFromCapture ?? { main: false, floating: false },
		captureHideable: captureShield.available,
		captureAnswered: settings.hideFromCapture !== undefined,
		idleMinutes: settings.idleMinutes ?? 0,
		lockWithSystem: settings.lockWithSystem ?? false,
		systemLockReadable,
		updateCheck: settings.updateCheck ?? true,
		updateCheckAnswered: settings.updateCheck !== undefined,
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

/** Before any window, and again when the user changes it. */
export function applyLanguage(): void {
	setLanguage(applicationStore.getSettings().language ?? systemLanguage(app.getLocale()));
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

	if (input.language !== undefined) applyLanguage();
	captureShield.apply();
	if (input.autostart !== undefined) {
		setAutostart(updated.autostart);
	}

	return toPreferences();
}

export async function setUnlockPassword(password: string | null): Promise<void> {
	const unlockPasswordHash = password === null ? null : await hashPassword(password);
	// The session may have locked during the calculation.
	assertUnlocked();
	const current = applicationStore.getSettings();
	const keepLocks = password !== null && !!current.unlockPasswordHash;
	applicationStore.setSettings({
		...current,
		unlockPasswordHash,
		idleMinutes: keepLocks ? current.idleMinutes : 0,
		lockWithSystem: keepLocks && !!current.lockWithSystem,
	});
}

export const unlockAttempts = createUnlockAttempts({
	read: () => applicationStore.getSettings().failedUnlocks,
	write(failedUnlocks) {
		const { failedUnlocks: _previous, ...settings } = applicationStore.getSettings();
		applicationStore.setSettings(failedUnlocks ? { ...settings, failedUnlocks } : settings);
	},
	async check(password) {
		const { unlockPasswordHash } = applicationStore.getSettings();
		return !!unlockPasswordHash && verifyPassword(password, unlockPasswordHash);
	},
});
