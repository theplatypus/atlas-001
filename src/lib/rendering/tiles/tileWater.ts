import type { Position } from '$world/geometry/geometry.js';
import type { Bounds, DetailLake, WorldDetail } from '$world/detail/index.js';
import { latticeLat, latticeLon, tilePointToLonLat } from './tileGrid.js';
import type { TileLattice } from './tileGrid.js';

/**
 * Water on a vector tile's lattice: samples of lakes and sea ice to trace,
 * rivers ended on the shore as it is traced, and contours kept off lakes.
 *
 * Everything here depends only on the lattice of the zoom level, never on
 * which tile asks, so neighbouring tiles agree along their shared edge.
 */

/** Contours beside a lake start this far above it: the ground there is at least 1 m above the water. */
const ABOVE_WATER = 0.99;
/** Lakes are cut along this much of the coast's potential, so the cut wins at the shore. */
const LAKE_COAST_CUT = 20;
/** Lattice cells round a river's mouth searched for the shore as traced. */
const MOUTH_REACH = 2;
/** Halvings that place a contour's vertex on a lake's shore: finer than a tile's coordinates. */
const SHORE_HALVINGS = 16;

/** A tile's samples: `n` by `n`, sample (i, j) at lattice offset (i - 1, j - 1) from its corner. */
export interface TileSamples {
	lattice: TileLattice;
	n: number;
	level: number;
	/** Land potential at each sample. */
	potential: Float32Array;
}

const sampleLonLat = ({ lattice }: TileSamples, i: number, j: number): Position => [
	latticeLon(lattice, lattice.x * lattice.size + i - 1),
	latticeLat(lattice, lattice.y * lattice.size + j - 1)
];

export interface TileLake {
	lake: DetailLake;
	/** Positive in this lake, negative outside it. */
	values: Float32Array;
}

/**
 * The lakes on the samples: each one's values to trace its shore from, cut
 * along the coast, and the lake at each sample.
 */
export function sampleLakes(
	detail: WorldDetail,
	samples: TileSamples
): { lakes: TileLake[]; at: (DetailLake | undefined)[] } | undefined {
	const { n, level, potential } = samples;
	let values: Float32Array | undefined;
	const at: (DetailLake | undefined)[] = [];
	const found = new Map<string, DetailLake>();
	for (let j = 0; j < n; j++) {
		for (let i = 0; i < n; i++) {
			const [lon, lat] = sampleLonLat(samples, i, j);
			if (!detail.nearLake(lon, lat)) continue;
			const k = j * n + i;
			values ??= new Float32Array(n * n).fill(-1);
			const land = potential[k]!;
			const value = Math.min(detail.lakePotential(lon, lat, level), LAKE_COAST_CUT * land);
			const lake = value > 0 ? detail.lakeNear(lon, lat) : undefined;
			values[k] = value > 0 && !lake ? -value : value;
			if (lake) {
				at[k] = lake;
				found.set(lake.id, lake);
			}
		}
	}
	if (!values || found.size === 0) return undefined;
	const all = values;
	const lakes = [...found.values()].map((lake) => ({
		lake,
		// Another lake's samples are outside this one.
		values: found.size === 1 ? all : all.map((v, k) => (at[k] && at[k] !== lake ? -v : v))
	}));
	return { lakes, at };
}

/** Contours pass over lakes at their level: a hair under the ground beside them. */
export function flattenAtLakes(elevation: Float32Array, at: (DetailLake | undefined)[]): void {
	at.forEach((lake, k) => {
		if (lake) elevation[k] = lake.level + ABOVE_WATER;
	});
}

/**
 * A traced contour with every vertex that fell inside a lake moved out of it,
 * along the lattice edge it lies on, to the lake's shore.
 */
export function outOfLakes(
	detail: WorldDetail,
	{ lattice, level }: TileSamples,
	chain: Position[]
): Position[] {
	const wet = (px: number, py: number): boolean => {
		const [lon, lat] = tilePointToLonLat(lattice, px, py);
		return detail.nearLake(lon, lat) && detail.lakeAt(lon, lat, level) !== undefined;
	};
	let moved: Position[] | undefined;
	chain.forEach(([px, py], index) => {
		if (!wet(px, py)) {
			moved?.push(chain[index]!);
			return;
		}
		moved ??= chain.slice(0, index);
		const ends: Position[] = [];
		if (Number.isInteger(py)) ends.push([Math.ceil(px) - 1, py], [Math.floor(px) + 1, py]);
		if (Number.isInteger(px)) ends.push([px, Math.ceil(py) - 1], [px, Math.floor(py) + 1]);
		let best: Position | undefined;
		let nearest = Infinity;
		for (const [ex, ey] of ends) {
			if (wet(ex, ey)) continue;
			let inside = 0;
			let outside = 1;
			for (let k = 0; k < SHORE_HALVINGS; k++) {
				const t = (inside + outside) / 2;
				if (wet(px + (ex - px) * t, py + (ey - py) * t)) inside = t;
				else outside = t;
			}
			const out: Position = [px + (ex - px) * outside, py + (ey - py) * outside];
			const distance = Math.abs(out[0] - px) + Math.abs(out[1] - py);
			if (distance < nearest) {
				nearest = distance;
				best = out;
			}
		}
		// Between two lakes with no ground sampled between them: no line there.
		if (best) moved.push(best);
	});
	return moved ?? chain;
}

/** Sea ice at the samples, to trace its edge from; none where no sample has any. */
export function sampleSeaIce(
	detail: WorldDetail,
	samples: TileSamples,
	exact: Uint8Array
): Float32Array | undefined {
	if (!detail.icy) return undefined;
	const { n, level, potential } = samples;
	const values = new Float32Array(n * n).fill(-1);
	const at = (i: number, j: number) => {
		const [lon, lat] = sampleLonLat(samples, i, j);
		return detail.seaIce(lon, lat, level);
	};
	let any = false;
	for (let j = 0; j < n; j++) {
		for (let i = 0; i < n; i++) {
			const k = j * n + i;
			if (potential[k]! > 0) continue;
			values[k] = at(i, j);
			any ||= values[k]! > 0;
		}
	}
	if (!any) return undefined;
	// On land only beside ice, where the ice's edge is the shore: its cells
	// keep the shore exactly as traced, so ice and shore are one line.
	for (let j = 0; j < n - 1; j++) {
		for (let i = 0; i < n - 1; i++) {
			const corners = [j * n + i, j * n + i + 1, (j + 1) * n + i, (j + 1) * n + i + 1];
			if (!corners.some((k) => potential[k]! > 0)) continue;
			if (!corners.some((k) => potential[k]! <= 0 && values[k]! > 0)) continue;
			exact[j * n + i] = 1;
			corners.forEach((k, c) => {
				if (potential[k]! > 0 && values[k] === -1) values[k] = at(i + (c & 1), j + (c >> 1));
			});
		}
	}
	return values;
}

/**
 * The rivers that reach a tile, those into the sea ended on the shore as the
 * tile traces it: straight across each lattice cell, up to a fraction of a
 * cell from the shore itself. Marks the cells they end in as `exact`.
 */
export function tileRivers(
	detail: WorldDetail,
	samples: TileSamples,
	bounds: Bounds,
	exact: Uint8Array
): { river: number; line: Position[] }[] {
	const { lattice, n, level } = samples;
	const { size } = lattice;
	const scale = size * 2 ** lattice.z;
	const out: { river: number; line: Position[] }[] = [];
	for (const river of detail.riversIn(bounds)) {
		const line = detail.riverLine(river, level, bounds);
		if (line.length < 2) continue;
		if (detail.rivers[river]!.tail !== 'sea') {
			out.push({ river, line });
			continue;
		}
		const [lon, lat] = line.at(-1)!;
		const column = ((lon + 180) / 360) * scale;
		const r = (lat * Math.PI) / 180;
		const row = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * scale;
		const shore = nearestShore(detail, samples, column, row);
		if (shore) {
			const { point, cell } = shore;
			const i = cell[0] - lattice.x * size + 1;
			const j = cell[1] - lattice.y * size + 1;
			if (i >= 0 && j >= 0 && i < n - 1 && j < n - 1) exact[j * n + i] = 1;
			out.push({
				river,
				line: [...line.slice(0, -1), [latticeLon(lattice, point[0]), latticeLat(lattice, point[1])]]
			});
		} else {
			out.push({ river, line });
		}
	}
	return out;
}

/**
 * The point of the shore as marching squares draws it nearest a place, both
 * in lattice columns and rows of the zoom level, and the cell it lies in.
 */
function nearestShore(
	detail: WorldDetail,
	{ lattice, level }: TileSamples,
	column: number,
	row: number
): { point: Position; cell: [number, number] } | undefined {
	const c0 = Math.floor(column);
	const r0 = Math.floor(row);
	const known = new Map<string, number>();
	// Rounded as the tile's samples are, to cross each edge at the same point.
	const value = (c: number, r: number): number => {
		const key = `${c},${r}`;
		let v = known.get(key);
		if (v === undefined) {
			v = Math.fround(detail.potential(latticeLon(lattice, c), latticeLat(lattice, r), level));
			known.set(key, v);
		}
		return v;
	};
	let best: { point: Position; cell: [number, number] } | undefined;
	let nearest = Infinity;
	for (let reach = 0; reach <= MOUTH_REACH && !best; reach++) {
		for (let r = r0 - reach; r <= r0 + reach; r++) {
			for (let c = c0 - reach; c <= c0 + reach; c++) {
				if (Math.max(Math.abs(r - r0), Math.abs(c - c0)) !== reach) continue;
				const crossings: Position[] = [];
				for (const [ax, ay, bx, by] of [
					[c, r, c + 1, r],
					[c + 1, r, c + 1, r + 1],
					[c, r + 1, c + 1, r + 1],
					[c, r, c, r + 1]
				] as const) {
					const a = value(ax, ay);
					const b = value(bx, by);
					if (a > 0 === b > 0) continue;
					const t = a / (a - b);
					crossings.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
				}
				// Two crossings make one stretch of shore. Four make two, joined
				// either way: only their ends are sure to be on it.
				const stretches =
					crossings.length === 2
						? [[crossings[0]!, crossings[1]!] as const]
						: crossings.map((p) => [p, p] as const);
				for (const [a, b] of stretches) {
					const dx = b[0] - a[0];
					const dy = b[1] - a[1];
					const length = dx * dx + dy * dy;
					const along =
						length > 0
							? Math.min(1, Math.max(0, ((column - a[0]) * dx + (row - a[1]) * dy) / length))
							: 0;
					const point: Position = [a[0] + dx * along, a[1] + dy * along];
					const distance = Math.hypot(point[0] - column, point[1] - row);
					if (distance < nearest) {
						nearest = distance;
						best = { point, cell: [c, r] };
					}
				}
			}
		}
	}
	return best;
}

/** Whether a traced vertex lies on the edge of a cell marked `exact`. */
export function onExactCell(exact: Uint8Array, n: number, [px, py]: Position): boolean {
	const u = px + 1;
	const v = py + 1;
	const i = Math.floor(u);
	const j = Math.floor(v);
	const marked = (c: number, r: number) =>
		c >= 0 && r >= 0 && c < n - 1 && r < n - 1 && exact[r * n + c] === 1;
	return (
		marked(i, j) ||
		(u === i && marked(i - 1, j)) ||
		(v === j && marked(i, j - 1)) ||
		(u === i && v === j && marked(i - 1, j - 1))
	);
}
