import { randomUUID } from "node:crypto";
import { guarded as ipcMain } from "./guard";
import { validateReferences } from "../storage/references";
import type { CameraLayout, CameraLayoutTile, CreateLayoutInput } from "@shared/layout.types";
import { IPC_CHANNELS } from "@shared/ipc.types";
import { cameraLayoutSchema, createLayoutInputSchema } from "@shared/schemas";
import { applicationStore } from "../storage/applicationStore";
import { listCameras } from "../cameras/cameraRepository";

const DEFAULT_COLUMNS = 12;
const DEFAULT_ROW_HEIGHT = 80;
const DEFAULT_TILE_WIDTH = 6;
const DEFAULT_TILE_HEIGHT = 4;

function nowIso(): string {
	return new Date().toISOString();
}

function buildDefaultTiles(): CameraLayoutTile[] {
	const cameras = listCameras().filter((camera) => camera.enabled);
	const columnsPerRow = Math.max(1, Math.floor(DEFAULT_COLUMNS / DEFAULT_TILE_WIDTH));

	return cameras.map((camera, index) => ({
		id: randomUUID(),
		cameraId: camera.id,
		x: (index % columnsPerRow) * DEFAULT_TILE_WIDTH,
		y: Math.floor(index / columnsPerRow) * DEFAULT_TILE_HEIGHT,
		width: DEFAULT_TILE_WIDTH,
		height: DEFAULT_TILE_HEIGHT,
	}));
}

function createLayout(input: CreateLayoutInput, tiles: CameraLayoutTile[] = []): CameraLayout {
	const timestamp = nowIso();
	const layout: CameraLayout = {
		id: randomUUID(),
		name: input.name,
		columns: input.columns ?? DEFAULT_COLUMNS,
		rowHeight: input.rowHeight ?? DEFAULT_ROW_HEIGHT,
		tiles,
		createdAt: timestamp,
		updatedAt: timestamp,
	};
	applicationStore.setLayouts([...applicationStore.getLayouts(), layout]);
	return layout;
}

/** Ensures a layout exists so the viewer always has something to open on boot. */
export function ensureDefaultLayout(): CameraLayout {
	const layouts = applicationStore.getLayouts();
	if (layouts.length > 0) return layouts[0];
	return createLayout({ name: "Layout padrão" }, buildDefaultTiles());
}

export function registerLayoutHandlers(): void {
	ipcMain.handle(IPC_CHANNELS.layoutsList, (): CameraLayout[] => applicationStore.getLayouts());

	ipcMain.handle(IPC_CHANNELS.layoutsGetSelected, (): CameraLayout | null => {
		const selectedId = applicationStore.getSelectedLayoutId();
		const layouts = applicationStore.getLayouts();
		return layouts.find((layout) => layout.id === selectedId) ?? layouts[0] ?? null;
	});

	ipcMain.handle(IPC_CHANNELS.layoutsCreate, (_event, rawInput: unknown): CameraLayout => {
		const input = createLayoutInputSchema.parse(rawInput);
		return createLayout(input);
	});

	ipcMain.handle(IPC_CHANNELS.layoutsUpdate, (_event, rawLayout: unknown): void => {
		const updated = cameraLayoutSchema.parse(rawLayout);
		const layouts = applicationStore.getLayouts();
		const index = layouts.findIndex((layout) => layout.id === updated.id);
		if (index === -1) {
			throw new Error(`Layout "${updated.id}" não encontrado.`);
		}
		layouts[index] = { ...updated, updatedAt: nowIso() };
		validateReferences(listCameras(), layouts, null);
		applicationStore.setLayouts(layouts);
	});

	ipcMain.handle(IPC_CHANNELS.layoutsRemove, (_event, id: string): void => {
		const remaining = applicationStore.getLayouts().filter((layout) => layout.id !== id);
		applicationStore.setLayouts(remaining);
		if (applicationStore.getSelectedLayoutId() === id) {
			applicationStore.setSelectedLayoutId(remaining[0]?.id ?? null);
		}
		ensureDefaultLayout();
	});

	ipcMain.handle(IPC_CHANNELS.layoutsSelect, (_event, id: string): void => {
		validateReferences(listCameras(), applicationStore.getLayouts(), id);
		applicationStore.setSelectedLayoutId(id);
	});

	ipcMain.handle(IPC_CHANNELS.layoutsDuplicate, (_event, id: string): CameraLayout => {
		const source = applicationStore.getLayouts().find((layout) => layout.id === id);
		if (!source) {
			throw new Error(`Layout "${id}" não encontrado.`);
		}
		const timestamp = nowIso();
		const duplicated: CameraLayout = {
			...source,
			id: randomUUID(),
			name: `${source.name} (cópia)`,
			tiles: source.tiles.map((tile) => ({ ...tile, id: randomUUID() })),
			createdAt: timestamp,
			updatedAt: timestamp,
		};
		applicationStore.setLayouts([...applicationStore.getLayouts(), duplicated]);
		return duplicated;
	});
}
