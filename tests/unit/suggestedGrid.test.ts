import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editor } from '../../src/lib/editor/stores/editorStore.svelte.js';
import { GRID_STEPS, isWeak, nextGrid, suggestGrid } from '../../src/lib/editor/suggestedGrid.js';
import { gridResolution } from '../../src/lib/world/generation/gridGeometry.js';
import { createWorld, customExtent, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { hashesOf } from './worldHashes.js';

const extentOf = (id: string) => WORLD_PRESETS.find((p) => p.id === id)!.extent;
const SMALL = customExtent({ width: 24, height: 16, centerLon: 0, centerLat: 40 });
const WEAK = { memory: 2, handheld: true };
const settled = () => vi.waitUntil(() => !editor.busy, { timeout: 60_000, interval: 2 });
/** What the browser tells of its computer, from now on. */
const device = (told: { deviceMemory?: number; hardwareConcurrency?: number }) =>
	vi.stubGlobal('navigator', told);

afterEach(() => vi.unstubAllGlobals());

describe('weak devices', () => {
	it.each([
		['a phone that says nothing about memory', { cores: 4, handheld: true }, false],
		['a phone with little memory', { memory: 2, cores: 8, handheld: true }, true],
		['a phone with two cores', { cores: 2, handheld: true }, true],
		['a desktop that hides its cores', { cores: 2, handheld: false }, false],
		['a desktop with little memory', { memory: 1, cores: 4, handheld: false }, true],
		['a browser that tells nothing', { handheld: true }, false]
	])('%s', (_, told, weak) => {
		expect(isWeak(told)).toBe(weak);
	});
});

describe('the suggested grid', () => {
	it('is the usual one on an ordinary device', () => {
		const planet = suggestGrid(extentOf('planet'), { memory: 8, handheld: false }, false);
		expect(planet).toEqual({ cells: 1536, usual: 1536 });
	});

	it('is lowered for a planet, and says why', () => {
		const planet = extentOf('planet');
		expect(suggestGrid(planet, WEAK, false)).toEqual({ cells: 768, usual: 1536, reason: 'device' });
		expect(suggestGrid(planet, { handheld: false }, true)).toEqual({
			cells: 768,
			usual: 1536,
			reason: 'crash'
		});
	});

	it('leaves smaller worlds as they are', () => {
		expect(suggestGrid(extentOf('region'), WEAK, true)).toEqual({ cells: 256, usual: 256 });
		expect(suggestGrid(extentOf('continent'), WEAK, true)).toEqual({ cells: 512, usual: 512 });
	});

	it('goes to the next step, from between two as well, and stops at the ends', () => {
		expect(nextGrid(1536, 'coarser')).toBe(1024);
		expect(nextGrid(1536, 'finer')).toBe(2048);
		expect(nextGrid(160, 'coarser')).toBe(128);
		expect(nextGrid(160, 'finer')).toBe(192);
		expect(nextGrid(32, 'coarser')).toBeUndefined();
		expect(nextGrid(2048, 'finer')).toBeUndefined();
	});

	it('offers every usual and lowered grid as a step', () => {
		for (const { extent } of WORLD_PRESETS) {
			for (const device of [WEAK, { handheld: false }]) {
				expect(GRID_STEPS).toContain(suggestGrid(extent, device, false).cells);
			}
		}
	});
});

describe('the grid of the next world', () => {
	beforeEach(() => {
		device({ hardwareConcurrency: 8 });
		editor.selectSize('region');
	});

	it('follows the size selected', () => {
		editor.gridSize = 128;
		editor.selectSize('continent');
		expect(editor.gridSize).toBe(512);
		editor.selectSize('planet');
		expect(editor.gridSize).toBe(1536);
		device({ deviceMemory: 2 });
		editor.selectSize('planet');
		expect(editor.gridSize).toBe(768);
		editor.selectSize('custom');
		editor.setCustomSize({ width: 24, height: 16, centerLon: 0, centerLat: 40 });
		expect(editor.gridSize).toBe(96);
	});

	it('is what the world is made on, and no edit of it', async () => {
		editor.selectSize('custom');
		editor.setCustomSize({ width: 24, height: 16, centerLon: 0, centerLat: 40 });
		editor.gridSize = 64;
		await editor.newWorld('grid');
		expect(gridResolution(editor.world)).toBe(64);
		expect(editor.world.edits).toHaveLength(0);
		// The dice keeps it.
		await editor.newWorld('grid-other');
		expect(gridResolution(editor.world)).toBe(64);
		expect(editor.gridSize).toBe(64);
	});

	it('follows the world on the map: its parameter, undone, and an import', async () => {
		await editor.newWorld('grid', SMALL);
		expect(editor.gridSize).toBe(96);
		editor.setParam('height', 'resolution', 64);
		await settled();
		expect(editor.gridSize).toBe(64);
		editor.undo();
		await settled();
		expect(editor.gridSize).toBe(96);

		// A world the device would be suggested less for keeps its own grid.
		const other = createWorld({ seed: 'from-elsewhere', extent: SMALL });
		other.pipeline.stepParams.height = { ...other.pipeline.stepParams.height, resolution: 160 };
		await runStale(other);
		editor.gridSize = 32;
		await editor.importWorld(await worldSerializer.encode(other, { kind: 'recipe' }));
		await settled();
		expect(editor.gridSize).toBe(160);
		expect(hashesOf(editor.world)).toEqual(hashesOf(other));
	});

	it('is not changed by edits that leave the grid alone', async () => {
		await editor.newWorld('grid', SMALL);
		editor.selectSize('continent');
		editor.liveUpdate = false;
		editor.setParam('climate', 'axialTilt', 40);
		editor.liveUpdate = true;
		expect(editor.gridSize).toBe(512);
	});
});
