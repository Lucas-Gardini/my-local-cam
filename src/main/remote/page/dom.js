export function element(tag, props, ...children) {
	const node = Object.assign(document.createElement(tag), props);
	node.append(...children);
	return node;
}
/** The house may be there and not answer. */
export async function ask(url, patience = 15000) {
	const control = new AbortController();
	const timer = setTimeout(() => control.abort(), patience);
	try {
		return await fetch(url, { signal: control.signal });
	} finally {
		clearTimeout(timer);
	}
}
/** The address in the local network, which the house said in the last visit. */
export function homeLink(textContent) {
	let address = "";
	try {
		address = localStorage.getItem("local") ?? "";
	} catch {}
	return /^http:\/\/[\w.-]+:\d+$/.test(address) ? [element("a", { href: address, textContent, className: "home" })] : [];
}
export function button(textContent, ariaLabel, run, className = "") {
	const node = element("button", { type: "button", textContent, ariaLabel, className });
	node.addEventListener("click", () => run(node));
	return node;
}
