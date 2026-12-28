import { CubeSphereGrid } from '../fields/cubeSphere.js';
import { asLonLat } from '../fields/grid.js';
import type { FieldGrid } from '../fields/grid.js';
import { unitVector } from '../geometry/sphericalVoronoi.js';
import type { LonLatGrid } from '../fields/lonLatGrid.js';
import type { SkeletonCurves } from './curves.js';

/** The valleys burned into a grid, and the cells each crosses. */
export interface BurnedValleys {
	/** Per cell: the lowest valley bed crossing it, m; +Infinity where none does. */
	bed: Float32Array;
	/** Per valley, the cells its curve crosses, from its head down to its mouth. */
	cells: Int32Array[];
	/**
	 * Per cell: the next cell down the largest valley crossing it, the way water
	 * there should go; -1 where no valley leads on.
	 */
	route: Int32Array;
}

/** Steps per cell a valley's curve is followed at: enough that no crossed cell is skipped. */
const STEPS_PER_CELL = 4;
/** Passes that bring each cell's next down the route below it. */
const DESCENT_PASSES = 16;
/** How far below a cell its next down the route lies at least, m. */
const ROUTE_DROP = 0.1;

/** A line followed from point to point, a few steps to a cell. */
interface Line {
	/** Turns to the next point, and says in how many steps to go there. */
	to(lon: number, lat: number): number;
	/** The cell a share of the way there, or -1 outside the grid. */
	cellAt(t: number): number;
}

/** Straight in longitude and latitude. */
function overTheMap(grid: LonLatGrid): (lon: number, lat: number) => Line {
	return (bx, by) => {
		let [ax, ay] = [bx, by];
		return {
			to(lon, lat) {
				[ax, ay] = [bx, by];
				bx = grid.wrapX ? lon - 360 * Math.round((lon - ax) / 360) : lon;
				by = lat;
				const across = Math.abs(bx - ax) / grid.columnDegrees;
				const up = Math.abs(by - ay) / grid.cellHeight;
				return Math.max(1, Math.ceil(STEPS_PER_CELL * Math.max(across, up)));
			},
			cellAt: (t) => grid.cellAtByCells(ax + (bx - ax) * t, ay + (by - ay) * t)
		};
	};
}

/** Along great circles. */
function overTheGround(grid: CubeSphereGrid): (lon: number, lat: number) => Line {
	return (lon, lat) => {
		let b = unitVector(lon, lat);
		let a = b;
		return {
			to(nextLon, nextLat) {
				a = b;
				b = unitVector(nextLon, nextLat);
				const degrees = (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 180) / Math.PI;
				// Cells are 0.7 of their nominal width at the least.
				return Math.max(1, Math.ceil((STEPS_PER_CELL * degrees) / (0.7 * grid.cellSize)));
			},
			cellAt: (t) =>
				grid.cellOf(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)
		};
	};
}

/**
 * Burns the skeleton's valleys into a grid of the world, for flow routing.
 *
 * Each valley is followed from its head down to its mouth along the straight
 * lines between its anchors, a few steps per cell, so the cells it crosses
 * form an unbroken path. A cell takes the lowest bed of the valleys crossing
 * it. Each cell also records where the largest valley through it goes
 * next, so that water can be sent down the valley tree rather than over a
 * divide too fine for the grid to hold, and the burned surface falls a
 * little at every step of that route.
 */
export function burnValleys(curves: SkeletonCurves, grid: FieldGrid): BurnedValleys {
	const follow = grid instanceof CubeSphereGrid ? overTheGround(grid) : overTheMap(asLonLat(grid));
	const bed = new Float32Array(grid.cellCount).fill(Infinity);
	const route = new Int32Array(grid.cellCount).fill(-1);
	const routeArea = new Float32Array(grid.cellCount);
	const v = curves.valleys;
	const count = v.offsets.length - 1;
	const cells: Int32Array[] = [];
	const path: number[] = [];
	const pathArea: number[] = [];
	for (let c = 0; c < count; c++) {
		path.length = 0;
		pathArea.length = 0;
		const mouth = v.offsets[c]!;
		const head = v.offsets[c + 1]! - 1;
		const line = follow(v.x[head]!, v.y[head]!);
		// From the head down: anchor a, then a - 1, down to the mouth.
		for (let a = head; a > mouth; a--) {
			const steps = line.to(v.x[a - 1]!, v.y[a - 1]!);
			for (let s = a === head ? 0 : 1; s <= steps; s++) {
				const t = s / steps;
				const i = line.cellAt(t);
				if (i < 0) continue;
				const z = v.z[a]! + (v.z[a - 1]! - v.z[a]!) * t;
				if (z < bed[i]!) bed[i] = z;
				const area = v.area[a]! + (v.area[a - 1]! - v.area[a]!) * t;
				if (path[path.length - 1] !== i) {
					path.push(i);
					pathArea.push(area);
				} else if (area > pathArea[pathArea.length - 1]!) {
					pathArea[pathArea.length - 1] = area;
				}
			}
		}
		cells.push(Int32Array.from(path));
		for (let k = 0; k + 1 < path.length; k++) {
			const i = path[k]!;
			if (pathArea[k]! > routeArea[i]!) {
				routeArea[i] = pathArea[k]!;
				route[i] = path[k + 1]!;
			}
		}
	}
	// Down the route, always falling: each cell's next lies a little below it.
	// Repeated, as valleys sharing cells lower each other; a route that loops
	// back on itself only sinks a little more each pass and is cut off below.
	for (let pass = 0; pass < DESCENT_PASSES; pass++) {
		let changed = false;
		for (const path of cells) {
			for (let k = 0; k < path.length; k++) {
				const i = path[k]!;
				const j = route[i]!;
				if (j >= 0 && bed[j]! > bed[i]! - ROUTE_DROP) {
					bed[j] = bed[i]! - ROUTE_DROP;
					changed = true;
				}
			}
		}
		if (!changed) break;
	}
	return { bed, cells, route };
}
