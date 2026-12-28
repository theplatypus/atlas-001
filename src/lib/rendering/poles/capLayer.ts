import type * as maplibregl from 'maplibre-gl';
import { viewLight } from '../viewLight.js';
import type { ViewLight } from '../viewLight.js';
import { METRES_PER_DEGREE } from '../fieldImage.js';
import { CAP_LATITUDE, CAP_REACH, MOST_OVERLAP, POLES } from './capPlane.js';
import type { Pole } from './capPlane.js';

/**
 * The caps of the globe above the latitude MapLibre's tiles stop at, as a
 * layer of its own drawn over all the others: MapLibre stretches its last
 * row of pixels to the pole, and this covers the streaks.
 *
 * In 3D relief MapLibre also closes each pole with a cone, from the height of
 * the ground at the rim down to nothing at the pole, which would hide lower
 * ground. The cone is drawn first, unseen, to mark where it shows, and the
 * depth there is put back; ground in front of it still hides the cap. The
 * marking cone is brought nearer the eye in depth alone: raising it would
 * shift it on the screen and leave a ragged rim.
 *
 * MapLibre lays the parts of a line past its limit along the limit, so the cap
 * laps over the map by a few pixels to cover those.
 *
 * It has to come after every layer MapLibre drapes over the relief: one
 * between two of those would split them, and the later ones would draw their
 * streaks again.
 */

export const CAP_LAYER = 'polar-caps';

/** Points round each cap, and rings from its rim to the pole. */
const AROUND = 720;
const RINGS = 60;
/** Pixels the cap laps over the map: half the widest line, and what draping blurs. */
const OVERLAP_PIXELS = 4;
/** Metres the cap is brought nearer the eye by, and the cone that marks MapLibre's. */
const CAP_LIFT = 200;
const CONE_LIFT = 4000;
const NEAR_TO_FAR = [0, 1] as const;

const VERTEX = `
in vec3 a_place;
uniform highp sampler2D u_slope;
uniform float u_overlap;
uniform float u_exaggeration;
uniform float u_lift;
uniform bool u_raised;
uniform float u_reach;
out vec2 v_plane;
void main() {
	float lon = radians(a_place.x);
	// The outermost ring lies on the map beside the cap.
	float degrees = a_place.y - (a_place.z < 0.0 ? sign(a_place.y) * u_overlap : 0.0);
	float lat = radians(degrees);
	vec3 ground = vec3(sin(lon) * cos(lat), sin(lat), cos(lon) * cos(lat));
	vec2 mercator = vec2(a_place.x / 360.0 + 0.5, a_place.y > 0.0 ? 0.0 : 1.0);
	v_plane = vec2(0.5) + vec2(cos(lon), sin(lon)) * (90.0 - abs(degrees)) / u_reach;
	// MapLibre's cone comes down to sea level at the pole.
	float height = a_place.z > 0.0 ? 0.0 : textureLod(u_slope, v_plane, 0.0).b * u_exaggeration;
	gl_Position = u_raised
		? interpolateProjectionFor3D(mercator, ground, height)
		: interpolateProjection(mercator, ground, 0.0);
	if (u_raised) {
		vec4 up = interpolateProjectionFor3D(mercator, ground, height + u_lift);
		gl_Position.z = min(gl_Position.z, up.z / up.w * gl_Position.w);
	}
}`;

// The light is MapLibre's multidirectional hillshade, as the map beside the
// cap is lit with, but for slopes taken from the cap's own heights.
const FRAGMENT = `#version 300 es
precision highp float;
#define LIGHTS 4
in vec2 v_plane;
out vec4 color;
uniform sampler2D u_ground;
uniform sampler2D u_overlay;
uniform sampler2D u_slope;
uniform bool u_unseen;
uniform bool u_lit;
uniform float u_pole;
uniform float u_steepness;
uniform float u_altitude;
uniform float u_azimuths[LIGHTS];
uniform vec4 u_shadows[LIGHTS];
uniform vec4 u_highlights[LIGHTS];
void main() {
	if (u_unseen) {
		color = vec4(0.0);
		return;
	}
	color = texture(u_ground, v_plane);
	if (u_lit) {
		vec2 out_ = normalize(v_plane - 0.5 + vec2(1e-9, 0.0));
		vec2 slope = texture(u_slope, v_plane).rg;
		float east = dot(slope, vec2(-out_.y, out_.x));
		float north = -u_pole * dot(slope, out_);
		vec2 deriv = vec2(east, -north) * u_steepness;
		vec4 light = vec4(0.0);
		for (int i = 0; i < LIGHTS; i++) {
			float angle = (sin(u_altitude) + cos(u_altitude) *
				(deriv.y * cos(u_azimuths[i]) - deriv.x * sin(u_azimuths[i]))) /
				sqrt(1.0 + dot(deriv, deriv));
			float shade = clamp(angle, 0.0, 1.0);
			light += (shade > 0.5 ? u_highlights[i] * (2.0 * shade - 1.0) : u_shadows[i] * (1.0 - 2.0 * shade))
				/ float(LIGHTS);
		}
		color = light + color * (1.0 - light.a);
	}
	vec4 over = texture(u_overlay, v_plane);
	color = over + color * (1.0 - over.a);
}`;

// A triangle over the whole screen, at the far plane.
const FAR_VERTEX = `#version 300 es
in vec3 a_place;
void main() {
	vec2 at = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
	gl_Position = vec4(at, 1.0, 1.0) + 0.0 * a_place.xyzz;
}`;
const FAR_FRAGMENT = `#version 300 es
precision highp float;
out vec4 color;
void main() { color = vec4(0.0); }`;

const UNIFORMS = [
	'u_projection_matrix',
	'u_projection_fallback_matrix',
	'u_projection_tile_mercator_coords',
	'u_projection_clipping_plane',
	'u_projection_transition',
	'u_overlap',
	'u_exaggeration',
	'u_lift',
	'u_raised',
	'u_reach',
	'u_ground',
	'u_overlay',
	'u_slope',
	'u_unseen',
	'u_lit',
	'u_pole',
	'u_steepness',
	'u_altitude',
	'u_azimuths',
	'u_shadows',
	'u_highlights'
] as const;

interface Programs {
	cap: WebGLProgram;
	at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
	far: WebGLProgram;
}

/** A cap's picture and heights, as it is drawn. */
export interface CapDrawing {
	ground: HTMLCanvasElement;
	overlay: HTMLCanvasElement;
	/** Heights on the cap's plane, `size` by `size`; none while the ground is flat. */
	heights?: Float32Array;
	size?: number;
}

interface OnCard {
	drawing: CapDrawing;
	/** Set when the pictures, or the heights, have yet to be sent to the graphics card. */
	stale: { pictures: boolean; heights: boolean };
	array?: WebGLVertexArrayObject;
	vertices?: WebGLBuffer;
	indices?: WebGLBuffer;
	textures?: Record<'ground' | 'overlay' | 'slope', WebGLTexture>;
}

export class CapLayer implements maplibregl.CustomLayerInterface {
	readonly id = CAP_LAYER;
	readonly type = 'custom';
	readonly renderingMode = '3d';
	/** Whether the light of 3D relief shines on the caps. */
	lit = false;
	#map: maplibregl.Map | undefined;
	#caps = new Map<Pole, OnCard>();
	#programs = new Map<string, Programs>();
	#mesh = meshTriangles();
	#depths: { layers: number; range: readonly [number, number] } | undefined;

	/** Shows a cap, or takes it away. */
	show(pole: Pole, drawing: CapDrawing | undefined): void {
		const cap = this.#caps.get(pole);
		if (!drawing) {
			if (cap) this.#free(cap);
			this.#caps.delete(pole);
		} else if (cap) {
			cap.stale.pictures = true;
			cap.stale.heights ||= cap.drawing.heights !== drawing.heights;
			cap.drawing = drawing;
		} else {
			this.#caps.set(pole, { drawing, stale: { pictures: true, heights: true } });
		}
		this.#map?.triggerRepaint();
	}

	onAdd(map: maplibregl.Map): void {
		this.#map = map;
	}

	onRemove(): void {
		for (const pole of POLES) this.show(pole, undefined);
		this.#programs.clear();
		this.#map = undefined;
	}

	render(context: WebGLRenderingContext | WebGL2RenderingContext, args: unknown): void {
		const { shaderData, defaultProjectionData: projection } =
			args as maplibregl.CustomRenderMethodInput;
		const map = this.#map;
		// Close up the globe gives way to the flat map, which has no poles.
		if (!map || this.#caps.size === 0 || shaderData.variantName === 'mercator') return;
		const gl = context as WebGL2RenderingContext;
		const { cap: program, at, far } = this.#programsFor(gl, shaderData);
		const raised = Boolean(map.terrain);
		const depthRange = raised ? this.#depthRangeOf(gl, map) : NEAR_TO_FAR;
		gl.disable(gl.CULL_FACE);
		gl.disable(gl.BLEND);
		for (const [pole, cap] of this.#caps) {
			this.#send(gl, pole, cap);
			gl.useProgram(program);
			gl.uniformMatrix4fv(at.u_projection_matrix, false, projection.mainMatrix as Float32Array);
			gl.uniformMatrix4fv(
				at.u_projection_fallback_matrix,
				false,
				projection.fallbackMatrix as Float32Array
			);
			gl.uniform4f(at.u_projection_tile_mercator_coords, ...projection.tileMercatorCoords);
			gl.uniform4f(at.u_projection_clipping_plane, ...projection.clippingPlane);
			gl.uniform1f(at.u_projection_transition, projection.projectionTransition);
			gl.uniform1f(at.u_exaggeration, raised ? map.terrain!.exaggeration : 0);
			gl.uniform1i(at.u_raised, raised ? 1 : 0);
			gl.uniform1f(at.u_reach, 2 * CAP_REACH);
			gl.uniform1f(at.u_overlap, Math.min(MOST_OVERLAP, OVERLAP_PIXELS / pixelsPerDegree(map)));
			gl.uniform1f(at.u_pole, pole);
			this.#light(gl, at, viewLight(map.getZoom(), map.getBearing()), cap);
			(['ground', 'overlay', 'slope'] as const).forEach((name, unit) => {
				gl.activeTexture(gl.TEXTURE0 + unit);
				gl.bindTexture(gl.TEXTURE_2D, cap.textures![name]);
				gl.uniform1i(at[`u_${name}`], unit);
			});
			gl.activeTexture(gl.TEXTURE0);
			gl.bindVertexArray(cap.array!);
			const { ground, cone } = this.#mesh;
			if (raised) {
				gl.enable(gl.DEPTH_TEST);
				gl.colorMask(false, false, false, false);
				gl.depthMask(false);
				gl.depthFunc(gl.LEQUAL);
				gl.enable(gl.STENCIL_TEST);
				gl.stencilMask(0xff);
				gl.clearStencil(0);
				gl.clear(gl.STENCIL_BUFFER_BIT);
				gl.stencilFunc(gl.ALWAYS, 1, 0xff);
				gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
				gl.uniform1i(at.u_unseen, 1);
				gl.uniform1f(at.u_lift, CONE_LIFT);
				gl.drawElements(gl.TRIANGLES, cone, gl.UNSIGNED_INT, 4 * ground);
				gl.useProgram(far);
				gl.stencilFunc(gl.EQUAL, 1, 0xff);
				gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
				gl.depthMask(true);
				gl.depthFunc(gl.ALWAYS);
				gl.depthRange(1, 1);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				gl.depthRange(...depthRange);
				gl.clear(gl.STENCIL_BUFFER_BIT);
				gl.disable(gl.STENCIL_TEST);
				gl.colorMask(true, true, true, true);
				gl.useProgram(program);
				gl.depthFunc(gl.LEQUAL);
			} else gl.disable(gl.DEPTH_TEST);
			gl.depthMask(raised);
			gl.uniform1i(at.u_unseen, 0);
			gl.uniform1f(at.u_lift, CAP_LIFT);
			gl.drawElements(gl.TRIANGLES, ground, gl.UNSIGNED_INT, 0);
			gl.bindVertexArray(null);
		}
	}

	/**
	 * The depths MapLibre draws the relief between. They change only with its
	 * layers, and asking the graphics card for them holds up the page.
	 */
	#depthRangeOf(gl: WebGL2RenderingContext, map: maplibregl.Map): readonly [number, number] {
		const layers = map.getLayersOrder().length;
		if (this.#depths?.layers !== layers) {
			const [near, far] = gl.getParameter(gl.DEPTH_RANGE) as Float32Array;
			this.#depths = { layers, range: [near!, far!] };
		}
		return this.#depths.range;
	}

	#light(gl: WebGL2RenderingContext, at: Programs['at'], light: ViewLight, cap: OnCard): void {
		gl.uniform1i(at.u_lit, this.lit && cap.drawing.heights ? 1 : 0);
		gl.uniform1f(at.u_steepness, light.steepness);
		gl.uniform1f(at.u_altitude, light.altitude);
		gl.uniform1fv(at.u_azimuths, light.azimuths);
		gl.uniform4fv(at.u_shadows, light.shadows);
		gl.uniform4fv(at.u_highlights, light.highlights);
	}

	/** Sends a cap's new pictures and heights to the graphics card. */
	#send(gl: WebGL2RenderingContext, pole: Pole, cap: OnCard): void {
		const { drawing, stale } = cap;
		if (!cap.textures) {
			cap.array = gl.createVertexArray()!;
			cap.vertices = gl.createBuffer()!;
			cap.indices = gl.createBuffer()!;
			gl.bindVertexArray(cap.array);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cap.indices);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.#mesh.indices, gl.STATIC_DRAW);
			gl.bindBuffer(gl.ARRAY_BUFFER, cap.vertices);
			gl.bufferData(gl.ARRAY_BUFFER, meshPlaces(pole), gl.STATIC_DRAW);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
			gl.bindVertexArray(null);
			cap.textures = {
				ground: gl.createTexture()!,
				overlay: gl.createTexture()!,
				slope: gl.createTexture()!
			};
		}
		if (stale.heights) {
			stale.heights = false;
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
			const { heights = new Float32Array(1), size = 1 } = drawing;
			gl.bindTexture(gl.TEXTURE_2D, cap.textures.slope);
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA16F,
				size,
				size,
				0,
				gl.RGBA,
				gl.FLOAT,
				groundOf(heights, size)
			);
			smooth(gl, false);
		}
		if (stale.pictures) {
			stale.pictures = false;
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
			for (const name of ['ground', 'overlay'] as const) {
				gl.bindTexture(gl.TEXTURE_2D, cap.textures[name]);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawing[name]);
				smooth(gl, true);
			}
		}
	}

	#free(cap: OnCard): void {
		const gl = this.#map?.getCanvas().getContext('webgl2');
		if (!gl || !cap.textures) return;
		gl.deleteVertexArray(cap.array!);
		gl.deleteBuffer(cap.vertices!);
		gl.deleteBuffer(cap.indices!);
		for (const texture of Object.values(cap.textures)) gl.deleteTexture(texture);
	}

	/** The programs for a projection: MapLibre hands over its own shader code for it. */
	#programsFor(
		gl: WebGL2RenderingContext,
		{ variantName, vertexShaderPrelude, define }: maplibregl.CustomRenderMethodInput['shaderData']
	): Programs {
		let made = this.#programs.get(variantName);
		if (!made) {
			const cap = link(
				gl,
				`#version 300 es\n${vertexShaderPrelude}\n${define}\n${VERTEX}`,
				FRAGMENT
			);
			const at = {} as Programs['at'];
			for (const name of UNIFORMS) at[name] = gl.getUniformLocation(cap, name);
			made = { cap, at, far: link(gl, FAR_VERTEX, FAR_FRAGMENT) };
			this.#programs.set(variantName, made);
		}
		return made;
	}
}

/** The bound texture read smoothly, from smaller copies of itself when it is drawn small. */
function smooth(gl: WebGL2RenderingContext, small: boolean): void {
	if (small) gl.generateMipmap(gl.TEXTURE_2D);
	gl.texParameteri(
		gl.TEXTURE_2D,
		gl.TEXTURE_MIN_FILTER,
		small ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR
	);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
	const program = gl.createProgram()!;
	for (const [type, source] of [
		[gl.VERTEX_SHADER, vertex],
		[gl.FRAGMENT_SHADER, fragment]
	] as const) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			throw new Error(`Polar caps: ${gl.getShaderInfoLog(shader)}`);
		}
		gl.attachShader(program, shader);
		gl.deleteShader(shader);
	}
	gl.bindAttribLocation(program, 0, 'a_place');
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		throw new Error(`Polar caps: ${gl.getProgramInfoLog(program)}`);
	}
	return program;
}

/** The triangles of a cap, then those of MapLibre's cone, and how many corners each has. */
function meshTriangles(): { indices: Uint32Array; ground: number; cone: number } {
	const out: number[] = [];
	const across = AROUND + 1;
	for (let r = 0; r <= RINGS; r++) {
		for (let a = 0; a < AROUND; a++) {
			const i = r * across + a;
			out.push(i, i + 1, i + across, i + 1, i + across + 1, i + across);
		}
	}
	const ground = out.length;
	const rim = across;
	const tip = (RINGS + 2) * across;
	for (let a = 0; a < AROUND; a++) out.push(rim + a, rim + a + 1, tip + a);
	return { indices: Uint32Array.from(out), ground, cone: out.length - ground };
}

/**
 * A cap's points, ring by ring: longitude, latitude, and -1 for the ring that
 * laps over the map, 1 for the tip of the cone and 0 for all between.
 */
function meshPlaces(pole: Pole): Float32Array {
	const out: number[] = [];
	for (let r = -1; r <= RINGS + 1; r++) {
		const from = Math.min(RINGS, Math.max(0, r)) / RINGS;
		const lat = pole * (CAP_LATITUDE + (90 - CAP_LATITUDE) * from);
		for (let a = 0; a <= AROUND; a++) {
			out.push(-180 + (360 * a) / AROUND, lat, r < 0 ? -1 : r > RINGS ? 1 : 0);
		}
	}
	return Float32Array.from(out);
}

/** Pixels of the screen to a degree of the ground, at the middle of a globe. */
export function pixelsPerDegree(map: maplibregl.Map): number {
	// A globe keeps its size as it turns, and the map's zoom goes by latitude,
	// up to the one Mercator stops at.
	const lat = Math.min(CAP_LATITUDE, Math.abs(map.getCenter().lat));
	return ((512 / 360) * 2 ** map.getZoom()) / Math.cos((lat * Math.PI) / 180);
}

/** How steeply the ground rises along the plane and down it, in metres per metre, and its height. */
function groundOf(heights: Float32Array, size: number): Float32Array {
	const out = new Float32Array(4 * size * size);
	const step = ((2 * CAP_REACH) / size) * METRES_PER_DEGREE;
	const held = (i: number) => Math.min(size - 1, Math.max(0, i));
	for (let j = 0; j < size; j++) {
		for (let i = 0; i < size; i++) {
			const [w, e] = [held(i - 1), held(i + 1)];
			const [n, s] = [held(j - 1), held(j + 1)];
			const k = 4 * (j * size + i);
			out[k] = (heights[j * size + e]! - heights[j * size + w]!) / (Math.max(1, e - w) * step);
			out[k + 1] = (heights[s * size + i]! - heights[n * size + i]!) / (Math.max(1, s - n) * step);
			out[k + 2] = heights[j * size + i]!;
		}
	}
	return out;
}
