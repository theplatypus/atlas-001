import { describe, expect, it } from 'vitest';
import {
	asLonLat,
	atWorldEdge,
	gridOf,
	lonLatGrid,
	newLocated,
	readBetween,
	readWeighted
} from '../../src/lib/world/fields/grid.js';
import type { GridSpec } from '../../src/lib/world/fields/grid.js';
import { KM_PER_DEGREE } from '../../src/lib/world/fields/lonLatGrid.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';
import { fieldDimensions } from '../../src/lib/world/generation/gridGeometry.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';
import * as old from './fixtures/gridReference.js';

const WORLDS = {
	region: { minX: -10, minY: 35, maxX: 10, maxY: 50 },
	'high-latitude world': { minX: 12.3, minY: 58.7, maxX: 71.9, maxY: 84.1 },
	planet: { minX: -180, minY: -85, maxX: 180, maxY: 85 }
};
const PLACES = 10_000;

describe.each(Object.entries(WORLDS))('the raster of a %s', (_name, extent) => {
	const { width, height } = fieldDimensions(extent, 256);
	const geometry = old.gridGeometry(extent, width, height);
	const raster = { width, height, extent, wrapX: geometry.wrapX };
	const grid = lonLatGrid(extent, width, height);
	const random = rngFromString('grid').next;
	const data = Float32Array.from({ length: width * height }, () => random() * 2000 - 1000);
	const spanX = extent.maxX - extent.minX;
	const spanY = extent.maxY - extent.minY;

	/** Places all over the world, on its edges and corners, and a little beyond them. */
	const places: [number, number][] = [];
	for (const x of [extent.minX, extent.maxX, extent.minX + spanX / 3])
		for (const y of [extent.minY, extent.maxY, extent.minY + spanY / 3]) places.push([x, y]);
	while (places.length < PLACES) {
		const x = extent.minX + (random() * 1.1 - 0.05) * spanX;
		const y = extent.minY + (random() * 1.1 - 0.05) * spanY;
		const side = places.length % 5;
		places.push([
			side === 0 ? extent.minX : side === 1 ? extent.maxX : x,
			side === 2 ? extent.minY : side === 3 ? extent.maxY : y
		]);
	}
	const cells = Array.from({ length: PLACES }, () => Math.floor(random() * width * height));
	cells.push(0, width - 1, (height - 1) * width, width * height - 1);

	it('measures cells as before', () => {
		expect(grid.wrapX).toBe(geometry.wrapX);
		expect(grid.cellWidth).toEqual(geometry.cellWidth);
		expect(grid.cellHeight).toBe(geometry.cellHeight);
		expect(grid.cellSize).toBe(Math.max(spanX / width, spanY / height));
		for (const i of cells) {
			const row = Math.floor(i / width);
			const flat = geometry.cellWidth[row]! * geometry.cellHeight;
			expect(grid.areaKm2(i)).toBe(flat * KM_PER_DEGREE * KM_PER_DEGREE);
			expect(grid.sedimentAreaKm2(i)).toBe(flat * KM_PER_DEGREE ** 2);
			expect(grid.lonLatOf(i, [0, 0])).toEqual([
				extent.minX + (((i % width) + 0.5) / width) * spanX,
				extent.minY + ((row + 0.5) / height) * spanY
			]);
			expect(grid.lonLatByCells(i, [0, 0])).toEqual([
				extent.minX + ((i % width) + 0.5) * (spanX / width),
				extent.minY + (row + 0.5) * (spanY / height)
			]);
		}
	});

	it('steps to the same neighbours over the same distances', () => {
		const whole = { ...geometry, width, height };
		for (const i of cells) {
			for (let d = 0; d <= 8; d++) {
				const j = old.receiverOf(whole, i, d);
				expect(grid.neighbour(i, d)).toBe(j);
				if (d === 0) continue;
				expect(grid.onEdge(i) ? grid.edgeNeighbour(i, d) : i + grid.offsets[d]!).toBe(j);
				const step = old.stepLength(geometry, Math.floor(i / width), d);
				expect(grid.step(i, d)).toBe(step);
				expect(grid.steps[9 * grid.stepClass(i) + d]).toBe(step);
			}
			const row = Math.floor(i / width);
			const col = i % width;
			const end = row === 0 || row === height - 1;
			const side = !geometry.wrapX && (col === 0 || col === width - 1);
			expect(atWorldEdge(grid, i)).toBe(end || side);
		}
	});

	it('finds the same cells', () => {
		for (const [x, y] of places) {
			expect(grid.cellAt(x, y)).toBe(old.cellAt(raster, x, y));
			expect(grid.cellAtTurned(x, y)).toBe(old.latticeCellAt(raster, x, y));
		}
	});

	it('reads between cells as before', () => {
		const field = new ScalarField({ width, height, extent, data });
		const at = newLocated();
		for (const [x, y] of places) {
			expect(readBetween(data, grid.locate(x, y, 'wrap', at))).toBe(
				old.sampleGrid(data, raster, x, y)
			);
			const clamped = old.scalarSample(data, raster, x, y);
			expect(readWeighted(data, grid.locate(x, y, 'clamp', at))).toBe(clamped);
			expect(field.sample(x, y)).toBe(clamped);
			grid.locateScaled(x, y, at);
			const w = [(1 - at.tx) * (1 - at.ty), at.tx * (1 - at.ty), (1 - at.tx) * at.ty];
			expect(
				data[at.a]! * w[0]! +
					data[at.b]! * w[1]! +
					data[at.c]! * w[2]! +
					data[at.d]! * (at.tx * at.ty)
			).toBe(old.preclimateSample(data, raster, x, y));
		}
	});

	it('is one panel, and gives windows of itself', () => {
		const [panel, ...others] = grid.panels();
		expect(others).toEqual([]);
		expect(panel).toMatchObject({ width, height, extent, wrapX: geometry.wrapX });
		const window = grid.window(2, 5, 1, 8);
		expect(window).toMatchObject({ width: 8, height: 4, wrapX: false });
		expect(window.cellWidth).toEqual(geometry.cellWidth.slice(2, 6));
		expect(window.extent.minX).toBe(extent.minX + spanX / width);
	});
});

describe('grids from their specs', () => {
	const spec: GridSpec = { kind: 'lonlat', width: 32, height: 24, extent: WORLDS.region };

	it('are built once, and again from a copy sent to another thread', () => {
		expect(gridOf(spec)).toBe(gridOf(structuredClone(spec)));
		expect(gridOf(gridOf(spec).spec)).toBe(gridOf(spec));
		expect(gridOf({ ...spec, height: 25 })).not.toBe(gridOf(spec));
		expect(asLonLat(gridOf(spec)).spec).toEqual(spec);
	});

	it('are refused when their kind is not known', () => {
		expect(() => gridOf({ ...spec, kind: 'hexagons' } as unknown as GridSpec)).toThrow(
			/"hexagons"/
		);
	});
});
