import { describe, expect, it } from 'vitest';
import {
	createWorld,
	customExtent,
	defaultHotspotCountFor,
	DEFAULT_EXTENT,
	footprintOf,
	presetMatching,
	WORLD_PRESETS
} from '../../src/lib/world/model/world.js';
import { extentArea, spansGlobe } from '../../src/lib/world/model/types.js';

describe('custom world footprints', () => {
	it('builds the extent of a long thin world', () => {
		const extent = customExtent({ width: 120, height: 20, centerLon: 0, centerLat: 10 });
		expect(extent).toEqual({ minX: -60, maxX: 60, minY: 0, maxY: 20 });
		expect(spansGlobe(extent)).toBe(false);
	});

	it('moves a centre too close to the pole, keeping the size', () => {
		const extent = customExtent({ width: 60, height: 40, centerLon: 0, centerLat: 80 });
		expect(extent.minY).toBe(45);
		expect(extent.maxY).toBe(85);
		const east = customExtent({ width: 100, height: 20, centerLon: 170, centerLat: 0 });
		expect(east.maxX).toBe(180);
		expect(east.maxX - east.minX).toBe(100);
	});

	it('clamps out-of-range sizes', () => {
		const extent = customExtent({ width: 400, height: 2, centerLon: 0, centerLat: 0 });
		expect(extent.maxX - extent.minX).toBe(359);
		expect(extent.maxY - extent.minY).toBe(5);
		expect(spansGlobe(extent)).toBe(false);
	});

	it('never spans the globe nor leaves the limits, whatever it is given', () => {
		for (const width of [-10, 0, 5, 200, 359, 360, 1000, Number.NaN]) {
			for (const height of [0, 40, 170, 300]) {
				for (const centerLat of [-200, -84, 0, 89]) {
					const e = customExtent({ width, height, centerLon: 179, centerLat });
					expect(spansGlobe(e)).toBe(false);
					expect(e.minX).toBeGreaterThanOrEqual(-180);
					expect(e.maxX).toBeLessThanOrEqual(180);
					expect(e.minY).toBeGreaterThanOrEqual(-85);
					expect(e.maxY).toBeLessThanOrEqual(85);
				}
			}
		}
	});

	it('round-trips footprints, and names presets', () => {
		for (const preset of WORLD_PRESETS) {
			expect(presetMatching(preset.extent)).toBe(preset.id);
			if (preset.id !== 'planet') {
				expect(customExtent(footprintOf(preset.extent))).toEqual(preset.extent);
			}
		}
		const custom = customExtent({ width: 90, height: 30, centerLon: 10, centerLat: -5 });
		expect(footprintOf(custom)).toEqual({ width: 90, height: 30, centerLon: 10, centerLat: -5 });
		expect(presetMatching(custom)).toBeUndefined();
	});

	it('derives detail from a custom footprint as from a preset', () => {
		const region = createWorld({ seed: 's', extent: DEFAULT_EXTENT });
		const twice = customExtent({ width: 120, height: 40, centerLon: 0, centerLat: 30 });
		expect(extentArea(twice)).toBe(2 * extentArea(DEFAULT_EXTENT));
		const world = createWorld({ seed: 's', extent: twice });
		const count = (w: typeof world) => w.pipeline.stepParams.controlPoints!.count as number;
		expect(count(world) / count(region)).toBeGreaterThan(1.8);
		expect(count(world) / count(region)).toBeLessThan(2.2);
	});

	it('gives a planet more hotspots than a continent, and a continent more than a region', () => {
		const counts = WORLD_PRESETS.map((preset) => {
			const world = createWorld({ seed: 's', extent: preset.extent });
			const count = world.pipeline.stepParams.intraplate!.hotspotCount as number;
			expect(count).toBe(defaultHotspotCountFor(preset.extent));
			return count;
		});
		const [region, continent, planet] = counts as [number, number, number];
		expect(region).toBeGreaterThanOrEqual(1);
		expect(continent).toBeGreaterThan(region);
		expect(planet).toBeGreaterThan(continent);
	});
});
