import { describe, expect, it } from 'vitest';
import { convert, rasterOver } from '../../src/lib/world/fields/adapters.js';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import type { FieldGrid } from '../../src/lib/world/fields/grid.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';

const cube = cubeSphereGrid(96);
const raster = rasterOver(cube);
const RADIANS = Math.PI / 180;

/** Broad hills all over the sphere, from -1 to 1. */
function hills(lon: number, lat: number): number {
	const across = Math.cos(lat * RADIANS);
	const x = across * Math.cos(lon * RADIANS);
	const y = across * Math.sin(lon * RADIANS);
	const z = Math.sin(lat * RADIANS);
	return (Math.sin(7 * x + 1) + Math.sin(6 * y - 2) + Math.sin(8 * z)) / 3;
}

function on(grid: FieldGrid, value: (lon: number, lat: number) => number): Float32Array {
	const at: Position = [0, 0];
	return Float32Array.from({ length: grid.cellCount }, (_, i) => {
		grid.lonLatOf(i, at);
		return value(at[0], at[1]);
	});
}

/** The largest difference between two fields, up to a latitude. */
function furthest(grid: FieldGrid, a: Float32Array, b: Float32Array, latitude: number): number {
	const at: Position = [0, 0];
	let most = 0;
	for (let i = 0; i < a.length; i++) {
		grid.lonLatOf(i, at);
		if (Math.abs(at[1]) <= latitude) most = Math.max(most, Math.abs(a[i]! - b[i]!));
	}
	return most;
}

describe('between the cube-sphere and a raster', () => {
	it('is as fine as the cube-sphere at the equator, from pole to pole', () => {
		expect(raster.spec).toEqual({
			kind: 'lonlat',
			width: 384,
			height: 192,
			extent: { minX: -180, minY: -90, maxX: 180, maxY: 90 }
		});
	});

	it('brings a smooth field back to within 1% of its range', () => {
		const before = on(raster, hills);
		const there = convert(before, raster, cube, 'smooth');
		const back = convert(there, cube, raster, 'smooth');
		expect(furthest(raster, before, back, 80)).toBeLessThan(0.02);
		// Nor is it lost at the poles, where rows of the raster crowd together.
		expect(furthest(raster, before, back, 90)).toBeLessThan(0.02);
		expect(furthest(cube, there, on(cube, hills), 90)).toBeLessThan(0.02);
	});

	it('keeps categories whole', () => {
		const kinds = (lon: number, lat: number) => Math.floor(3 * hills(lon, lat)) * 7;
		const before = on(raster, kinds);
		const known = new Set(before);
		const there = convert(before, raster, cube, 'nearest');
		const back = convert(there, cube, raster, 'nearest');
		for (const values of [there, back])
			expect([...new Set(values)].filter((v) => !known.has(v))).toEqual([]);
		let changed = 0;
		for (let i = 0; i < before.length; i++) if (before[i] !== back[i]) changed++;
		expect(changed / before.length).toBeLessThan(0.05);
	});
});
