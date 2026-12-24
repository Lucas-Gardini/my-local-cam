export type Direction = "up" | "down" | "left" | "right" | "in" | "out";
export function bindPtz(
	target: EventTarget,
	send: (action: Direction | "stop") => void,
) {
	let moving = false;
	function stop() {
		if (!moving) return;
		moving = false;
		send("stop");
	}
	target.addEventListener("blur", stop);
	return {
		stop,
		move(direction: Direction) {
			if (moving) return;
			moving = true;
			send(direction);
		},
		dispose() {
			target.removeEventListener("blur", stop);
			stop();
		},
	};
}
