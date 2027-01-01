import type { Orientation } from "@shared/orientation";
import { axes, type Lens, type Look, type Projection, turnOf } from "./fisheye";

const VERTEX = `
attribute vec2 corner;
varying vec2 at;
void main() {
	at = vec2(corner.x, -corner.y);
	gl_Position = vec4(corner, 0.0, 1.0);
}`;

/** The same calculation as `sourceOf` in `fisheye.ts`, which has the tests. */
const FRAGMENT = `
precision highp float;
varying vec2 at;
uniform sampler2D video;
uniform vec3 right, down, forward;
uniform vec2 size, centre, radius;
uniform vec4 turn;
uniform float halfAngle;
uniform int projection;
float spread(float angle) {
	if (projection == 1) return sin(angle / 2.0);
	if (projection == 2) return tan(angle / 2.0);
	return angle;
}
void main() {
	gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
	vec3 ray = normalize(forward + right * at.x * size.x + down * at.y * size.y);
	float flatSize = length(ray.xy);
	float angle = atan(flatSize, ray.z);
	if (angle > halfAngle) return;
	vec2 place = ray.xy / max(flatSize, 0.000001) * spread(angle) / spread(halfAngle);
	vec2 source = centre + vec2(dot(turn.xy, place), dot(turn.zw, place)) * radius;
	if (source.x < 0.0 || source.x > 1.0 || source.y < 0.0 || source.y > 1.0) return;
	gl_FragColor = vec4(texture2D(video, source).rgb, 1.0);
}`;

const PROJECTIONS: Record<Projection, number> = { equidistant: 0, equisolid: 1, stereographic: 2 };

/** Draws the flat view in the graphics card. Throws when WebGL is not available. */
export function createFisheyeView(canvas: HTMLCanvasElement) {
	const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false });
	const program = gl?.createProgram();
	if (!gl || !program) throw new Error("WebGL indisponível");
	for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
		const shader = gl.createShader(type);
		if (!shader) throw new Error("WebGL indisponível");
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("WebGL indisponível");
	// biome-ignore lint/correctness/useHookAtTopLevel: it belongs to WebGL, not to React
	gl.useProgram(program);
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	const corner = gl.getAttribLocation(program, "corner");
	gl.enableVertexAttribArray(corner);
	gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
	gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
	for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
	for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
	const place = (name: string) => gl.getUniformLocation(program, name);
	const uniforms = {
		right: place("right"),
		down: place("down"),
		forward: place("forward"),
		size: place("size"),
		centre: place("centre"),
		radius: place("radius"),
		turn: place("turn"),
		halfAngle: place("halfAngle"),
		projection: place("projection"),
	};
	return {
		/** Without `frame`, only the direction changed and the last picture is used again. */
		draw(frame: TexImageSource | null, look: Look, lens: Lens, orientation: Orientation) {
			const width = Math.round(canvas.clientWidth * devicePixelRatio);
			const height = Math.round(canvas.clientHeight * devicePixelRatio);
			if (!width || !height || gl.isContextLost()) return;
			if (canvas.width !== width || canvas.height !== height) {
				canvas.width = width;
				canvas.height = height;
				gl.viewport(0, 0, width, height);
			}
			if (frame) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, frame);
			const [right, down, forward] = axes(look, lens.mount);
			const size = Math.tan((look.fov * Math.PI) / 360);
			gl.uniform3fv(uniforms.right, right);
			gl.uniform3fv(uniforms.down, down);
			gl.uniform3fv(uniforms.forward, forward);
			gl.uniform2f(uniforms.size, (size * width) / height, size);
			gl.uniform2f(uniforms.centre, lens.x, lens.y);
			gl.uniform2f(uniforms.radius, lens.rx, lens.ry);
			gl.uniform4fv(uniforms.turn, turnOf(orientation));
			gl.uniform1f(uniforms.halfAngle, (lens.angle * Math.PI) / 360);
			gl.uniform1i(uniforms.projection, PROJECTIONS[lens.projection]);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		},
		dispose() {
			gl.getExtension("WEBGL_lose_context")?.loseContext();
		},
	};
}
