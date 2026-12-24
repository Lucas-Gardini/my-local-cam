interface ToggleProps {
	checked: boolean;
	onChange: (checked: boolean) => void;
	label: string;
	disabled?: boolean;
}

export function Toggle({ checked, onChange, label, disabled = false }: ToggleProps) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			disabled={disabled}
			onClick={() => onChange(!checked)}
			className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:cursor-not-allowed disabled:opacity-40 ${
				checked
					? "border-white bg-white"
					: "border-zinc-700 bg-zinc-900 hover:border-zinc-600"
			}`}
		>
			<span
				className={`pointer-events-none inline-block h-4 w-4 rounded-full transition-transform ${
					checked ? "translate-x-5 bg-zinc-950" : "translate-x-1 bg-zinc-500"
				}`}
			/>
		</button>
	);
}
