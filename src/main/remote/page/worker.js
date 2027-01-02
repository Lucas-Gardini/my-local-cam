// Keeps the page, so the app opens at once. A new version is another worker: it brings the whole page before taking
// the place of this one, and then the page opens again. Nothing of the cameras is ever kept or answered here.
const KEPT = "page-VERSION";
const FILES = PAGE_FILES;

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.open(KEPT)
			.then((cache) => cache.addAll(FILES))
			.then(() => self.skipWaiting()),
	);
});
self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((names) => Promise.all(names.filter((name) => name !== KEPT).map((name) => caches.delete(name))))
			.then(() => self.clients.claim()),
	);
});
async function kept(request, file) {
	const cache = await caches.open(KEPT);
	return (await cache.match(file)) ?? fetch(request);
}
self.addEventListener("fetch", (event) => {
	const { pathname, origin } = new URL(event.request.url);
	if (origin === self.location.origin && FILES.includes(pathname)) event.respondWith(kept(event.request, pathname));
});
