import { spansGlobe } from '../model/types.js';
import type { WorldExtent } from '../model/types.js';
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
export function burnValleys(
	curves: SkeletonCurves,
	extent: WorldExtent,
	width: number,
	height: number
): BurnedValleys {
	const bed = new Float32Array(width * height).fill(Infinity);
	const route = new Int32Array(width * height).fill(-1);
	const routeArea = new Float32Array(width * height);
	const v = curves.valleys;
	const count = v.offsets.length - 1;
	const globe = spansGlobe(extent);
	const cellWidth = (extent.maxX - extent.minX) / width;
	const cellHeight = (extent.maxY - extent.minY) / height;
	const cells: Int32Array[] = [];
	const path: number[] = [];
	const pathArea: number[] = [];
	for (let c = 0; c < count; c++) {
		path.length = 0;
		pathArea.length = 0;
		const mouth = v.offsets[c]!;
		const head = v.offsets[c + 1]! - 1;
		// From the head down: anchor a, then a - 1, down to the mouth.
		let previousX = v.x[head]!;
		for (let a = head; a > mouth; a--) {
			const ax = previousX;
			let bx = v.x[a - 1]!;
			if (globe) bx -= 360 * Math.round((bx - ax) / 360);
			previousX = bx;
			const ay = v.y[a]!;
			const by = v.y[a - 1]!;
			const steps = Math.max(
				1,
				Math.ceil(
					STEPS_PER_CELL * Math.max(Math.abs(bx - ax) / cellWidth, Math.abs(by - ay) / cellHeight)
				)
			);
			for (let s = a === head ? 0 : 1; s <= steps; s++) {
				const t = s / steps;
				const x = ax + (bx - ax) * t;
				const y = ay + (by - ay) * t;
				let col = Math.floor((x - extent.minX) / cellWidth);
				const row = Math.floor((y - extent.minY) / cellHeight);
				if (globe) col = ((col % width) + width) % width;
				if (col < 0 || col >= width || row < 0 || row >= height) continue;
				const i = row * width + col;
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
