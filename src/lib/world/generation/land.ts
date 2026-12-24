import {
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL
} from '../model/types.js';
import type { IslandOrigin, ReadonlyWorld } from '../model/types.js';
import { lonLatGrid } from '../fields/grid.js';
import { signedCoastDistance } from './distanceField.js';
import { gridGeometry } from './gridGeometry.js';
import { resampleNearest } from './resample.js';
import { AGREEMENT_MARGIN, signedLandField } from './steps/coastline.js';

/**
 * Land as every stage after the height sees it: the ground above the sea.
 *
 * The land mask is the plan the height builds the land around, and the height
 * keeps every cell of it above the sea. What else rises above it - hotspot,
 * arc and coastal islands, or any ground raised later - is land too, with no
 * rule of its own. The mask itself is left alone: it belongs to the land mask
 * stage, and the regions follow it.
 */

/** Sea level, m. */
export const SEA_LEVEL = 0;

/**
 * Land on a `width` x `height` grid over the world: 1 where the elevation is
 * above sea level, 0 elsewhere. The elevation's own grid is every stage's
 * after the height; another is resampled to by nearest neighbour, as for a
 * world loaded with fields computed when the mask had a grid of its own.
 */
export function landFromElevation(
	world: ReadonlyWorld,
	width: number,
	height: number
): Float32Array {
	const elevation = world.fields.require(FIELD_HEIGHT);
	const land = new Float32Array(elevation.data.length);
	for (let i = 0; i < land.length; i++) land[i] = elevation.data[i]! > SEA_LEVEL ? 1 : 0;
	return resampleNearest(land, elevation.grid, lonLatGrid(elevation.extent, width, height));
}

/**
 * How much the field of ground raised out of the sea changes per cell from its
 * shore: about the slope of the land potential across a continent's coast, so
 * close-zoom detail roughens an island's shore as much as a continent's, and
 * never by enough to drown a cell of it.
 */
const ISLAND_SLOPE = 0.2;

/**
 * The field the coast is traced from: positive on land, negative at sea, on
 * the land mask's grid. The land potential, raised to the field of the ground
 * the height raised out of the sea wherever that is higher, with its sign held
 * to the land the elevation gives. A raised island's shore runs halfway
 * between its cells and the sea, and its field falls below the potential a
 * cell or two out to sea: the continents' coasts are untouched.
 */
export function signedLand(world: ReadonlyWorld): Float32Array {
	const mask = world.fields.require(FIELD_LAND_MASK);
	const potential = world.fields.get(FIELD_LAND_POTENTIAL);
	if (!world.fields.get(FIELD_HEIGHT)) return signedLandField(mask, potential);
	const usable = potential && potential.width === mask.width && potential.height === mask.height;
	const values = usable
		? new Float32Array(potential.data)
		: Float32Array.from(mask.data, (value) => value - 0.5);
	const land = landFromElevation(world, mask.width, mask.height);
	raiseToRaisedGround(world, values, land);
	for (let i = 0; i < values.length; i++) {
		values[i] =
			land[i]! >= 0.5
				? Math.max(values[i]!, AGREEMENT_MARGIN)
				: Math.min(values[i]!, -AGREEMENT_MARGIN);
	}
	return values;
}

/**
 * The land potential raised to the field of the ground raised out of the sea,
 * as `signedLand` raises it: positive exactly where the potential is or the
 * height raised ground. The stored potential itself where nothing was raised;
 * none when no potential is stored.
 */
export function potentialWithLand(world: ReadonlyWorld): Float32Array | undefined {
	const potential = world.fields.get(FIELD_LAND_POTENTIAL);
	if (!potential) return undefined;
	if (!world.fields.get(FIELD_HEIGHT)) return potential.data as Float32Array;
	const land = landFromElevation(world, potential.width, potential.height);
	const values = new Float32Array(potential.data);
	return raiseToRaisedGround(world, values, land) ? values : (potential.data as Float32Array);
}

/**
 * Raises `values`, on the land mask's grid, in place to the signed distance of
 * the ground above the sea (`land`, on the same grid) that the mask holds as
 * sea, scaled by `ISLAND_SLOPE`. Returns whether there was any.
 */
function raiseToRaisedGround(
	world: ReadonlyWorld,
	values: Float32Array,
	land: Float32Array
): boolean {
	const mask = world.fields.require(FIELD_LAND_MASK);
	const raised = new Float32Array(values.length);
	let any = false;
	for (let i = 0; i < raised.length; i++) {
		if (land[i]! >= 0.5 && mask.data[i]! < 0.5) {
			raised[i] = 1;
			any = true;
		}
	}
	if (!any) return false;
	const distance = raisedDistance(
		raised,
		mask.width,
		mask.height,
		gridGeometry(world.metadata.extent, mask.width, mask.height).wrapX
	);
	for (let i = 0; i < values.length; i++) {
		const island = distance[i]! * ISLAND_SLOPE;
		if (island > values[i]!) values[i] = island;
	}
	return true;
}

/** The last raised ground measured, and its distances. */
let lastRaised:
	{ raised: Float32Array; width: number; wrapX: boolean; distance: Float32Array } | undefined;

/**
 * Signed distance to the shores of the raised ground, in cells. Four stages
 * and the close-zoom detail ask for the same one in turn: it is kept, and
 * given again only for ground that is the same cell for cell.
 */
function raisedDistance(
	raised: Float32Array,
	width: number,
	height: number,
	wrapX: boolean
): Float32Array {
	const last = lastRaised;
	if (
		last &&
		last.width === width &&
		last.wrapX === wrapX &&
		last.raised.length === raised.length
	) {
		let i = 0;
		while (i < raised.length && raised[i] === last.raised[i]) i++;
		if (i === raised.length) return last.distance;
	}
	const distance = signedCoastDistance(raised, {
		width,
		height,
		cellWidth: 1,
		cellHeight: 1,
		wrapX
	});
	lastRaised = { raised, width, wrapX, distance };
	return distance;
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
