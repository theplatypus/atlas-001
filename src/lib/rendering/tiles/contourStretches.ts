import { stretchesByAspect } from '../contours.js';
import type { ContourLines, StretchProperties } from '../contours.js';
import { cutLineAtRims } from '../poles/capRim.js';

/** The stretches of one height and aspect that a tile holds, in its coordinates. */
export interface TileStretches {
	properties: StretchProperties;
	lines: [x: number, y: number][][];
}

/**
 * Contour lines cut by aspect, held as plain numbers: where each point lies on
 * the Web Mercator square, from 0 to 1 east and south, stretch after stretch.
 */
export class ContourStretches {
	/** Two numbers a point. */
	readonly #points: Float64Array;
	/** The first point of each stretch, and the end of the last. */
	readonly #starts: Uint32Array;
	/** Each height and aspect, with the first of its stretches. */
	readonly #groups: { properties: StretchProperties; first: number }[] = [];

	/** `cutAtRims` ends the lines at the rims of the poles' caps, which draw the rest. */
	constructor(lines: ContourLines, cutAtRims = false) {
		let points = new Float64Array(1 << 16);
		let starts = new Uint32Array(1 << 14);
		let used = 0;
		let count = 0;
		for (const { properties, stretches } of stretchesByAspect(lines)) {
			this.#groups.push({ properties, first: count });
			for (const stretch of stretches) {
				for (const line of cutAtRims ? cutLineAtRims(stretch) : [stretch]) {
					if (line.length < 2) continue;
					if (used + 2 * line.length > points.length) {
						points = grown(points, new Float64Array(2 * (used + 2 * line.length)));
					}
					if (count + 2 > starts.length) starts = grown(starts, new Uint32Array(2 * starts.length));
					for (const [lon, lat] of line) {
						points[used++] = lon / 360 + 0.5;
						points[used++] = mercatorY(lat);
					}
					starts[++count] = used / 2;
				}
			}
		}
		this.#points = points.slice(0, used);
		this.#starts = starts.slice(0, count + 1);
	}

	/** How many stretches there are. */
	get count(): number {
		return this.#starts.length - 1;
	}

	/** The bytes all of them take. */
	get bytes(): number {
		return this.#points.byteLength + this.#starts.byteLength;
	}

	/**
	 * What reaches into a tile `extent` units across, or within `buffer` of it.
	 * A stretch shorter than `shortest` is left out; one that leaves the tile
	 * keeps the segments that reach it, whole.
	 */
	inTile(
		z: number,
		x: number,
		y: number,
		{ extent, buffer, shortest }: { extent: number; buffer: number; shortest: number }
	): TileStretches[] {
		const points = this.#points;
		const starts = this.#starts;
		const tiles = 2 ** z;
		const scale = tiles * extent;
		const min = -buffer;
		const max = extent + buffer;
		const out: TileStretches[] = [];
		for (const [g, { properties, first }] of this.#groups.entries()) {
			const end = this.#groups[g + 1]?.first ?? this.count;
			const lines: TileStretches['lines'] = [];
			// A line that crosses the antimeridian runs on past the edge of the
			// map: what lies past it is drawn at the other edge.
			for (const lap of [-1, 0, 1]) {
				const left = (x + lap * tiles) * extent;
				const top = y * extent;
				for (let s = first; s < end; s++) {
					const from = starts[s]!;
					const to = starts[s + 1]!;
					let line: [number, number][] | undefined;
					let length: number | undefined;
					let ax = points[2 * from]! * scale - left;
					let ay = points[2 * from + 1]! * scale - top;
					for (let p = from + 1; p < to; p++) {
						const bx = points[2 * p]! * scale - left;
						const by = points[2 * p + 1]! * scale - top;
						const reaches =
							Math.max(ax, bx) >= min &&
							Math.min(ax, bx) <= max &&
							Math.max(ay, by) >= min &&
							Math.min(ay, by) <= max;
						if (reaches) {
							length ??= this.#length(from, to) * scale;
							if (length < shortest) break;
							if (!line) lines.push((line = [[Math.round(ax), Math.round(ay)]]));
							line.push([Math.round(bx), Math.round(by)]);
						} else {
							line = undefined;
						}
						ax = bx;
						ay = by;
					}
				}
			}
			if (lines.length > 0) out.push({ properties, lines });
		}
		return out;
	}

	#length(from: number, to: number): number {
		const points = this.#points;
		let length = 0;
		for (let p = from + 1; p < to; p++) {
			length += Math.hypot(
				points[2 * p]! - points[2 * p - 2]!,
				points[2 * p + 1]! - points[2 * p - 1]!
			);
		}
		return length;
	}
}

function grown<T extends Float64Array | Uint32Array>(from: T, to: T): T {
	to.set(from);
	return to;
}

/** How far down the Web Mercator square a latitude lies; past its edges, on them. */
function mercatorY(lat: number): number {
	const sin = Math.sin((lat * Math.PI) / 180);
	const y = 0.5 - (0.25 * Math.log((1 + sin) / (1 - sin))) / Math.PI;
	return Math.min(1, Math.max(0, y));
}
