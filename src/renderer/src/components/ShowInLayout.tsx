import { t } from "@shared/i18n";
export function ShowInLayout({
	checked,
	layoutName,
	onChange,
}: {
	checked: boolean;
	layoutName: string;
	onChange: (checked: boolean) => void;
}) {
	return (
		<label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
			<input
				type="checkbox"
				checked={checked}
				onChange={(event) => onChange(event.target.checked)}
				className="accent-white"
			/>
			<span>
				{t("Mostrar no layout atual")} <span className="text-zinc-400">({layoutName})</span>
			</span>
		</label>
	);
}
