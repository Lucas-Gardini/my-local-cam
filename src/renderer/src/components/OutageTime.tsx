import { useEffect, useState } from "react";
import { formatElapsed } from "../lib/outage";

export function OutageTime({ since }: { since: number }) {
	const [now, setNow] = useState(() => performance.now());
	useEffect(() => {
		const timer = window.setInterval(() => setNow(performance.now()), 1000);
		return () => window.clearInterval(timer);
	}, []);
	return <>Fora há {formatElapsed(now - since)}</>;
}
