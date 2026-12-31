type Listener = (kind: string, except?: string) => void;
const listeners = new Set<Listener>();

/** Tells every page that something changed, but the one that changed it and already knows. */
export function publish(kind: string, except?: string): void {
	for (const listener of listeners) listener(kind, except);
}
/** Each program delivers it to its own pages: the windows of the app, or the computers connected to the server. */
export function onPublish(listener: Listener): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}
