const IDLE_MS = 3000;

/** Decides when a camera shows its details: mouse over, keyboard focus or PTZ open. */
export function createReveal(notify: (visible: boolean) => void, autoHide: () => boolean) {
	let inside = false;
	let touched = false;
	let focused = false;
	let held = false;
	let idle = false;
	let visible = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function update() {
		const next = held || ((inside || focused) && !idle);
		if (next !== visible) {
			visible = next;
			notify(next);
		}
	}
	function wake() {
		idle = false;
		clearTimeout(timer);
		if ((inside || focused) && (touched || autoHide()))
			timer = setTimeout(() => {
				idle = true;
				update();
			}, IDLE_MS);
		update();
	}
	return {
		wake,
		pointer(on: boolean, touch = false) {
			// A finger always leaves after a tap, so the timer is what hides the details.
			if (touch && !on) return;
			inside = on;
			touched = touch;
			wake();
		},
		focus(on: boolean) {
			focused = on;
			wake();
		},
		hold(on: boolean) {
			held = on;
			update();
		},
		dispose() {
			clearTimeout(timer);
		},
	};
}
