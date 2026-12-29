import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import multicastDns from "multicast-dns";

export const REMOTE_NAME = /^mylocalcam-[0-9a-f]{12}\.local$/;

export function newRemoteName(): string {
	return `mylocalcam-${randomBytes(6).toString("hex")}.local`;
}

/** Publishes the viewer's IPv4 address on the selected LAN interface. */
export async function announceRemote(name: string, address: string, lost: () => void) {
	const dns = multicastDns({ bind: "0.0.0.0", interface: address });
	const record = { name, type: "A" as const, data: address, ttl: 120, flush: true };
	let active = false;
	let closed = false;
	let announcement: ReturnType<typeof setTimeout> | undefined;

	function close() {
		if (closed) return;
		closed = true;
		clearTimeout(announcement);
		const destroy = () => {
			try {
				dns.destroy();
			} catch {
				// Binding the socket may have failed.
			}
		};
		if (active) dns.respond([{ ...record, ttl: 0 }], destroy);
		else destroy();
	}

	function fail() {
		close();
		lost();
	}

	const matches = (value: string) => value.toLowerCase().replace(/\.$/, "") === name;
	dns.on("error", fail);
	dns.on("response", (packet) => {
		if (closed) return;
		if (packet.answers.some((answer) =>
			matches(answer.name) &&
			(answer.type === "AAAA" || answer.type === "CNAME" || (answer.type === "A" && answer.data !== address)),
		)) fail();
	});
	dns.on("query", (packet, peer) => {
		if (closed || !active) return;
		const questions = packet.questions.filter((question) =>
			matches(question.name) && (question.type === "A" || String(question.type) === "ANY"),
		);
		if (!questions.length) return;
		if (peer.port !== 5353) {
			dns.respond({ id: packet.id, questions, answers: [{ ...record, ttl: 10, flush: false }] }, peer);
		} else if (!packet.answers.some((answer) =>
			answer.type === "A" && matches(answer.name) && answer.data === address && (answer.ttl ?? 0) >= 60,
		)) {
			dns.respond([record]);
		}
	});

	// Check ownership before answering. The persisted random suffix keeps ordinary installs distinct.
	await delay(Math.random() * 250);
	for (let attempt = 0; attempt < 3 && !closed; attempt++) {
		dns.query({ questions: [{ name, type: "A" }], authorities: [{ ...record, flush: false }] }, (error) => {
			if (error && !closed) fail();
		});
		await delay(250);
	}
	if (closed) return null;
	dns.respond([record], (error) => {
		if (error && !closed) fail();
	});
	active = !closed;
	announcement = setTimeout(() => dns.respond([record]), 1000);
	return close;
}
