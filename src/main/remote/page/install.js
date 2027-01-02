// Decides what to show first, apart from the screen so that it can be tested.

/** iPads present themselves as Macs, which have no touch. */
export const isApple = ({ userAgent, maxTouchPoints }) =>
	/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/** The code of the link, or nothing. */
export function cleanCode(hash) {
	try {
		const code = decodeURIComponent(hash).replace(/^#|[\s-]/g, "").toUpperCase();
		return /^[A-Z0-9]{8}$/.test(code) ? code : "";
	} catch {
		return "";
	}
}

/**
 * On Apple devices the installed app does not receive the access given in the browser, so there
 * the code of the link waits to be typed in the app.
 */
export function firstStep({ apple, installed, code, paired }) {
	if (paired) return "watch";
	if (apple) return code && !installed ? "install" : "type";
	return code ? "redeem" : "type";
}
