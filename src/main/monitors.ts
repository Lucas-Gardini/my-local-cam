import type { MonitorInfo } from "@shared/settings.types";
import type { Bounds } from "./windowPlacement";

export interface SavedMonitor {
	id: number;
	label: string;
	bounds: Bounds;
	/** Takes part when the windows open. */
	chosen: boolean;
	layoutId: string | null;
}
export interface Monitor {
	id: number;
	label: string;
	bounds: Bounds;
	scaleFactor?: number;
}

const samePlace = (a: Bounds, b: Bounds) =>
	a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** The system may give another number to the same monitor after it is unplugged. */
export function matchMonitor(saved: SavedMonitor[], { id, label, bounds }: Monitor): SavedMonitor | undefined {
	return (
		saved.find((monitor) => monitor.id === id) ??
		saved.find((monitor) => monitor.label === label && samePlace(monitor.bounds, bounds))
	);
}

function change(saved: SavedMonitor[], monitor: Monitor, values: Partial<SavedMonitor>): SavedMonitor[] {
	const { id, label, bounds } = monitor;
	const known = matchMonitor(saved, monitor);
	const updated = { chosen: true, layoutId: null, ...known, id, label, bounds, ...values };
	return known ? saved.map((entry) => (entry === known ? updated : entry)) : [...saved, updated];
}
export const chooseMonitor = (saved: SavedMonitor[], monitor: Monitor, chosen: boolean) =>
	change(saved, monitor, { chosen });
export const rememberLayout = (saved: SavedMonitor[], monitor: Monitor, layoutId: string) =>
	change(saved, monitor, { layoutId });

export const layoutFor = (saved: SavedMonitor[], monitor: Monitor): string | null =>
	matchMonitor(saved, monitor)?.layoutId ?? null;

const isChosen = (saved: SavedMonitor[], monitor: Monitor) => matchMonitor(saved, monitor)?.chosen ?? true;

/** Every connected monitor but the one with the main window, except those left out. */
export const toOpen = <T extends Monitor>(saved: SavedMonitor[], connected: T[], home: number): T[] =>
	connected.filter((monitor) => monitor.id !== home && isChosen(saved, monitor));

export function describeMonitors(saved: SavedMonitor[], connected: Monitor[], home: number): MonitorInfo[] {
	return connected.map((monitor, index) => {
		const { id, label, bounds, scaleFactor = 1 } = monitor;
		return {
			id,
			name: label || `Monitor ${index + 1}`,
			size: `${Math.round(bounds.width * scaleFactor)}×${Math.round(bounds.height * scaleFactor)}`,
			main: id === home,
			chosen: isChosen(saved, monitor),
		};
	});
}
