import type { Rng } from './rng.js';
import type { FbmParams } from './noise.js';
import { createNoise2D, createNoise3D } from './noise.js';
import type { WorldExtent } from '../model/types.js';
import { spansGlobe } from '../model/types.js';

/**
 * Noise sampled over the world surface.
 *
 * A bounded region is a flat patch, so plain 2D noise is right for it. A planet
 * is not: sampling lon/lat as if it were a plane produces a hard seam at the
 * antimeridian and smears every feature into a spoke at the poles, because a
 * degree of longitude is not a fixed distance.
 *
 * For a global world the sample point is placed on an actual sphere in 3D and
 * read from 3D noise. The sphere has radius 180/pi so one unit of arc equals
 * one degree, which keeps feature sizes identical to the planar case - the same
 * `noiseScale` means the same thing in both worlds. Continuity across the
 * antimeridian and at the poles then comes for free: there is no edge on a
 * sphere to be discontinuous across.
 */
export interface SurfaceNoise {
	/**
	 * Single-octave noise in roughly [-1, 1].
	 *
	 * Frequency is passed separately rather than folded into the coordinates:
	 * on a sphere x and y are angles, so scaling them would move the sample to a
	 * different place on the globe instead of changing the feature size.
	 */
	raw(x: number, y: number, frequency: number): number;
	/**
	 * The weighted sum of `raw` at several frequencies - `weights[k] *
	 * raw(x, y, frequencies[k])` for every k - placing the point once.
	 */
	rawSum(x: number, y: number, frequencies: Float64Array, weights: Float64Array): number;
	/** `raw` at each of several frequencies, written into `out`, placing the point once. */
	rawEach(x: number, y: number, frequencies: Float64Array, out: Float64Array): void;
	/** Fractal Brownian motion, normalized to roughly [-1, 1]. */
	fbm(x: number, y: number, params: FbmParams): number;
	/** Ridged multifractal, normalized to roughly [0, 1]. */
	ridged(x: number, y: number, params: FbmParams): number;
	/** True when sampling on a sphere rather than a plane. */
	readonly spherical: boolean;
}

/** Radius at which one unit of arc length equals one degree. */
const DEGREE_RADIUS = 180 / Math.PI;

export function createSurfaceNoise(rng: Rng, extent: WorldExtent): SurfaceNoise {
	if (!spansGlobe(extent)) {
		const noise = createNoise2D(rng);
		return {
			spherical: false,
			raw: (x, y, frequency) => noise(x * frequency, y * frequency),
			rawSum: (x, y, frequencies, weights) => {
				let sum = 0;
				for (let k = 0; k < frequencies.length; k++) {
					const f = frequencies[k]!;
					sum += weights[k]! * noise(x * f, y * f);
				}
				return sum;
			},
			rawEach: (x, y, frequencies, out) => {
				for (let k = 0; k < frequencies.length; k++) {
					const f = frequencies[k]!;
					out[k] = noise(x * f, y * f);
				}
			},
			fbm: (x, y, params) => accumulate(params, (f) => noise(x * f, y * f)),
			ridged: (x, y, params) => accumulateRidged(params, (f) => noise(x * f, y * f))
		};
	}

	const noise = createNoise3D(rng);
	const toRad = Math.PI / 180;
	// Reused across calls: this runs once per cell of a large grid.
	const point = { x: 0, y: 0, z: 0 };
	const project = (lon: number, lat: number): void => {
		const phi = lat * toRad;
		const lambda = lon * toRad;
		const cosPhi = Math.cos(phi);
		point.x = DEGREE_RADIUS * cosPhi * Math.cos(lambda);
		point.y = DEGREE_RADIUS * cosPhi * Math.sin(lambda);
		point.z = DEGREE_RADIUS * Math.sin(phi);
	};

	return {
		spherical: true,
		raw: (x, y, frequency) => {
			project(x, y);
			return noise(point.x * frequency, point.y * frequency, point.z * frequency);
		},
		rawSum: (x, y, frequencies, weights) => {
			project(x, y);
			const { x: px, y: py, z: pz } = point;
			let sum = 0;
			for (let k = 0; k < frequencies.length; k++) {
				const f = frequencies[k]!;
				sum += weights[k]! * noise(px * f, py * f, pz * f);
			}
			return sum;
		},
		rawEach: (x, y, frequencies, out) => {
			project(x, y);
			const { x: px, y: py, z: pz } = point;
			for (let k = 0; k < frequencies.length; k++) {
				const f = frequencies[k]!;
				out[k] = noise(px * f, py * f, pz * f);
			}
		},
		fbm: (x, y, params) => {
			project(x, y);
			const { x: px, y: py, z: pz } = point;
			return accumulate(params, (f) => noise(px * f, py * f, pz * f));
		},
		ridged: (x, y, params) => {
			project(x, y);
			const { x: px, y: py, z: pz } = point;
			return accumulateRidged(params, (f) => noise(px * f, py * f, pz * f));
		}
	};
}

function accumulate(params: FbmParams, sample: (frequency: number) => number): number {
	let amplitude = 1;
	let frequency = params.frequency;
	let sum = 0;
	let norm = 0;
	const octaves = Math.max(1, Math.floor(params.octaves));
	for (let octave = 0; octave < octaves; octave++) {
		sum += amplitude * sample(frequency);
		norm += amplitude;
		amplitude *= params.persistence;
		frequency *= params.lacunarity;
	}
	return norm > 0 ? sum / norm : 0;
}

function accumulateRidged(params: FbmParams, sample: (frequency: number) => number): number {
	let amplitude = 1;
	let frequency = params.frequency;
	let sum = 0;
	let norm = 0;
	const octaves = Math.max(1, Math.floor(params.octaves));
	for (let octave = 0; octave < octaves; octave++) {
		const ridge = 1 - Math.abs(sample(frequency));
		sum += amplitude * ridge * ridge;
		norm += amplitude;
		amplitude *= params.persistence;
		frequency *= params.lacunarity;
	}
	return norm > 0 ? sum / norm : 0;
}
