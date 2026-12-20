import { FIELD_ISLANDS, FIELD_LAND_MASK, FIELD_LAND_POTENTIAL } from '../model/types.js';
import type { IslandOrigin, ReadonlyWorld } from '../model/types.js';
import { signedCoastDistance } from './distanceField.js';
import { gridGeometry } from './gridGeometry.js';
import { resampleNearest } from './resample.js';
import { signedLandField } from './steps/coastline.js';

/**
 * Land as every stage after the height sees it: the land mask, plus the
 * islands the height stage raised out of the sea, whatever their origin
 * (hotspot, arc or coastal).
 *
 * The mask itself is left alone - it belongs to the land mask stage, and the
 * regions follow it - so the islands are added here, by the stages that read
 * land, rather than written into it.
 */

/**
 * Land on a `width` x `height` grid over the world: 1 on the land mask or a
 * volcanic island, 0 elsewhere, both resampled to that grid by nearest
 * neighbour. The land mask alone, copied, where there are no islands.
 */
export function landMaskWithIslands(
	world: ReadonlyWorld,
	width: number,
	height: number
): Float32Array {
	const mask = world.fields.require(FIELD_LAND_MASK);
	const resampled = resampleNearest(mask.data, mask.width, mask.height, width, height);
	// Copied: resampling to the mask's own grid hands back the mask itself.
	const land = resampled === mask.data ? new Float32Array(mask.data) : resampled;
	const islands = islandsOn(world, width, height);
	if (islands) {
		for (let i = 0; i < land.length; i++) if (islands[i]! >= 0.5) land[i] = 1;
	}
	return land;
}

/**
 * How much an island's field changes per cell from its shore: about the slope
 * of the land potential across a continent's coast, so close-zoom detail
 * roughens an island's shore as much as a continent's, and never by enough
 * to drown a cell of it.
 */
const ISLAND_SLOPE = 0.2;

/**
 * The field the coast is traced from, with the islands: positive on land,
 * negative at sea, on the land mask's grid. The mask's own field
 * (`signedLandField`), raised to the islands' field wherever that is higher.
 * An island's shore runs halfway between its cells and the sea, and its field
 * falls below the mask's a cell or two out to sea: the continents' coasts are
 * untouched.
 */
export function signedLandWithIslands(world: ReadonlyWorld): Float32Array {
	const mask = world.fields.require(FIELD_LAND_MASK);
	return raiseToIslands(world, signedLandField(mask, world.fields.get(FIELD_LAND_POTENTIAL)));
}

/**
 * The land potential raised to the islands' field, as `signedLandWithIslands`
 * raises the coast field: positive exactly where the potential is or an
 * island is. The stored potential itself where there are no islands; none
 * when no potential is stored.
 */
export function landPotentialWithIslands(world: ReadonlyWorld): Float32Array | undefined {
	const potential = world.fields.get(FIELD_LAND_POTENTIAL);
	if (!potential) return undefined;
	return raiseToIslands(world, new Float32Array(potential.data), potential.data);
}

/**
 * `values`, on the land mask's grid, raised in place to the islands' signed
 * distance, scaled by `ISLAND_SLOPE`. Returns `unchanged` (by default
 * `values`) when there are no islands.
 */
function raiseToIslands(
	world: ReadonlyWorld,
	values: Float32Array,
	unchanged: Float32Array = values
): Float32Array {
	const mask = world.fields.require(FIELD_LAND_MASK);
	const islands = islandsOn(world, mask.width, mask.height);
	if (!islands) return unchanged;
	const distance = signedCoastDistance(islands, {
		width: mask.width,
		height: mask.height,
		cellWidth: 1,
		cellHeight: 1,
		wrapX: gridGeometry(world.metadata.extent, mask.width, mask.height).wrapX
	});
	for (let i = 0; i < values.length; i++) {
		const island = distance[i]! * ISLAND_SLOPE;
		if (island > values[i]!) values[i] = island;
	}
	return values;
}

/** The islands on a grid, or undefined when there are none. */
function islandsOn(world: ReadonlyWorld, width: number, height: number): Float32Array | undefined {
	const field = world.fields.get(FIELD_ISLANDS);
	if (!field || !field.data.some((value) => value >= 0.5)) return undefined;
	const islands = resampleNearest(field.data, field.width, field.height, width, height);
	return islands.some((value) => value >= 0.5) ? islands : undefined;
}

/**
 * Whether an island stands at a place: on its islands cell or one of the
 * eight around it, since a hotspot's island need not cover the very cell the
 * hotspot lies in. With `origin`, only an island of that origin counts.
 */
export function islandAt(
	world: ReadonlyWorld,
	x: number,
	y: number,
	origin?: IslandOrigin
): boolean {
	const field = world.fields.get(FIELD_ISLANDS);
	if (!field) return false;
	const { width, height } = field;
	const at = cellOf(world, x, y);
	if (!at) return false;
	const wrapX = gridGeometry(field.extent, width, height).wrapX;
	for (let dr = -1; dr <= 1; dr++) {
		for (let dc = -1; dc <= 1; dc++) {
			const r = at.row + dr;
			let c = at.col + dc;
			if (r < 0 || r >= height) continue;
			if (c < 0 || c >= width) {
				if (!wrapX) continue;
				c = (c + width) % width;
			}
			const value = field.data[r * width + c]!;
			if (origin === undefined ? value >= 0.5 : Math.round(value) === origin) return true;
		}
	}
	return false;
}

/** The origin of the island on the islands cell at a place, or undefined at sea or on the mask's land. */
export function islandOriginAt(
	world: ReadonlyWorld,
	x: number,
	y: number
): IslandOrigin | undefined {
	const field = world.fields.get(FIELD_ISLANDS);
	const at = cellOf(world, x, y);
	if (!field || !at) return undefined;
	const value = field.data[at.row * field.width + at.col]!;
	return value >= 0.5 ? (Math.round(value) as IslandOrigin) : undefined;
}

/** The islands cell a place falls in, or undefined without islands or outside them. */
function cellOf(
	world: ReadonlyWorld,
	x: number,
	y: number
): { row: number; col: number } | undefined {
	const field = world.fields.get(FIELD_ISLANDS);
	if (!field) return undefined;
	const { extent, width, height } = field;
	const col = Math.floor(((x - extent.minX) / (extent.maxX - extent.minX)) * width);
	const row = Math.floor(((y - extent.minY) / (extent.maxY - extent.minY)) * height);
	if (row < 0 || row >= height || col < 0 || col >= width) return undefined;
	return { row, col };
}
