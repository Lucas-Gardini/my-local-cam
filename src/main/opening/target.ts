import { t } from "@shared/i18n";
/** What a shortcut or another program asked to see. It only opens screens. */
export interface Target {
	/** Name or id. */
	layout?: string;
	camera?: string;
	fullscreen: boolean;
}
interface Named {
	id: string;
	name: string;
}
const LONGEST = 200;

export function readTarget(argv: string[]): Target | null {
	function value(flag: string): string | undefined {
		const index = argv.findIndex((arg) => arg === flag || arg.startsWith(`${flag}=`));
		if (index < 0) return undefined;
		const text = argv[index] === flag ? argv[index + 1] : argv[index].slice(flag.length + 1);
		if (!text?.trim() || text.startsWith("--") || text.length > LONGEST) return undefined;
		return text.trim();
	}
	const layout = value("--layout");
	const camera = value("--camera");
	const fullscreen = argv.includes("--tela-cheia");
	if (!layout && !camera && !fullscreen) return null;
	return { ...(layout && { layout }), ...(camera && { camera }), fullscreen };
}

function find<T extends Named>(list: T[], wanted: string): T | undefined {
	const key = (text: string) => text.trim().toLocaleLowerCase();
	return (
		list.find(({ id }) => id === wanted) ??
		list.find(({ name }) => name === wanted) ??
		list.find(({ name }) => key(name) === key(wanted))
	);
}

export function resolveTarget(
	{ layout, camera }: Target,
	layouts: Named[],
	cameras: (Named & { enabled: boolean })[],
): { layoutId?: string; cameraId?: string; problems: string[] } {
	const problems: string[] = [];
	const foundLayout = layout && find(layouts, layout);
	if (layout && !foundLayout) problems.push(t("Não há um layout chamado “{0}”.", layout));
	const foundCamera = camera && find(cameras, camera);
	if (camera && !foundCamera) problems.push(t("Não há uma câmera chamada “{0}”.", camera));
	else if (foundCamera && !foundCamera.enabled) problems.push(t("A câmera “{0}” está pausada.", foundCamera.name));
	return {
		...(foundLayout && { layoutId: foundLayout.id }),
		...(foundCamera && foundCamera.enabled && { cameraId: foundCamera.id }),
		problems,
	};
}

/** For the menu of the icon in the Windows taskbar. `before` is what the program needs first, in development. */
export function layoutTasks(layouts: Named[], program: string, before: string[]) {
	// An id from a restored backup could be anything, and here it becomes part of a command line.
	return layouts.filter(({ id }) => /^[\w-]+$/.test(id)).map(({ id, name }) => ({
		type: "task" as const,
		title: name,
		description: t("Abrir o layout {0}", name).slice(0, 255),
		program,
		args: [...before.map((part) => `"${part}"`), `--layout=${id}`].join(" "),
		iconPath: program,
		iconIndex: 0,
	}));
}
