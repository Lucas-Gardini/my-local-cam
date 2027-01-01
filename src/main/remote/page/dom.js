export function element(tag, props, ...children) {
	const node = Object.assign(document.createElement(tag), props);
	node.append(...children);
	return node;
}
export function button(textContent, ariaLabel, run, className = "") {
	const node = element("button", { type: "button", textContent, ariaLabel, className });
	node.addEventListener("click", () => run(node));
	return node;
}
