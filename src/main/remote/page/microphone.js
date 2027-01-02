// The voice in the format that every camera understands: G.711 A-law, 8000 samples a second.
// The browser runs this file apart from the page, and there it receives the microphone.

const RATE = 8000;
/** 40 ms, the same step of go2rtc. */
const PART = 320;

/** One sample, from -1 to 1, in one byte. */
export function aLaw(value) {
	let level = Math.max(-32768, Math.min(32767, Math.round(value * 32767)));
	const sign = level >= 0 ? 0x80 : 0;
	if (level < 0) level = -level - 1;
	let exponent = 7;
	for (let mask = 0x4000; exponent > 0 && !(level & mask); mask >>= 1) exponent--;
	const mantissa = (level >> (exponent ? exponent + 3 : 4)) & 0x0f;
	return (sign | (exponent << 4) | mantissa) ^ 0x55;
}

/** Each sample that goes out is the average of the ones that came in during its time. `emit` gets each full part. */
export function createEncoder(rate, emit) {
	const step = rate / RATE;
	let sum = 0;
	let weight = 0;
	let part = new Uint8Array(PART);
	let length = 0;
	return (samples) => {
		for (const sample of samples) {
			let left = 1;
			while (weight + left >= step) {
				const used = step - weight;
				part[length++] = aLaw((sum + sample * used) / step);
				sum = 0;
				weight = 0;
				left -= used;
				if (length < PART) continue;
				emit(part);
				part = new Uint8Array(PART);
				length = 0;
			}
			sum += sample * left;
			weight += left;
		}
	};
}

if (typeof registerProcessor === "function")
	registerProcessor(
		"voice",
		class extends AudioWorkletProcessor {
			constructor() {
				super();
				this.encode = createEncoder(sampleRate, (part) => this.port.postMessage(part.buffer, [part.buffer]));
			}
			process([input]) {
				if (input[0]) this.encode(input[0]);
				return true;
			}
		},
	);
