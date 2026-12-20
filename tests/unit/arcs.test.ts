import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit } from '../../src/lib/world/model/world.js';
import {
	artifactState,
	invalidateDownstream,
	orderedSteps,
	runStep
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_PLATES,
	extentHeight,
	extentWidth,
	FIELD_ARC_RELIEF,
	FIELD_REGION_CELLS,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	spansGlobe
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';
import type { PlateAttributes } from '../../src/lib/world/generation/steps/plates.js';
import { arc } from '../../src/lib/world/generation/steps/plates.js';
import { placeArcVolcanoes } from '../../src/lib/world/generation/steps/tectonics.js';
import { regionOrder } from '../../src/lib/world/generation/regionRaster.js';
import { chamferNearest } from '../../src/lib/world/generation/distanceField.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { Lattice, CUTOFF } from '../../src/lib/world/generation/lattice.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';

/** Runs the pipeline only as far as the tectonics stage. */
async function upToTectonics(world: World): Promise<World> {
	for (const step of orderedSteps()) {
		if (step.outputs.some((o) => artifactState(world, o) !== 'valid')) {
			await runStep(world, step.id);
		}
		if (step.id === 'tectonics') break;
	}
	return world;
}

/**
 * The world's plates as the tectonics stage sees them: each cell's plate, the
 * crust and plate density of each region, and, for every cell, the nearest
 * cell on a plate boundary with the region across it.
 */
function boundaries(world: World) {
	const cells = world.fields.get(FIELD_REGION_CELLS)!;
	const { width, height } = cells;
	const regions = world.graphs.get(GRAPH_REGIONS)!;
	const plates = world.graphs.get(GRAPH_PLATES)!;
	const order = regionOrder(regions);
	const attributes = order.map(
		(id) => regions.getNodeAttributes(id) as unknown as RegionAttributes
	);
	const plateOf = attributes.map((a) => a.plate!);
	const density = (plate: string) =>
		(plates.getNodeAttributes(plate) as unknown as PlateAttributes).density;
	const plateAt = (i: number) => {
		const r = cells.data[i]!;
		return r >= 0 ? plateOf[r] : undefined;
	};
	const wrapX = spansGlobe(world.metadata.extent);
	const across = new Int32Array(width * height).fill(-1);
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const p = plateAt(i);
			if (p === undefined) continue;
			const neighbours = [
				col > 0 ? i - 1 : wrapX ? i + width - 1 : -1,
				col < width - 1 ? i + 1 : wrapX ? i - width + 1 : -1,
				row > 0 ? i - width : -1,
				row < height - 1 ? i + width : -1
			];
			for (const j of neighbours) {
				const q = j >= 0 ? plateAt(j) : undefined;
				if (q !== undefined && q !== p) {
					across[i] = cells.data[j]!;
					break;
				}
			}
		}
	}
	const grid = gridGeometry(world.metadata.extent, width, height);
	const { distance, source } = chamferNearest((i) => across[i]! >= 0, {
		width,
		height,
		cellWidth: grid.cellWidth,
		cellHeight: grid.cellHeight,
		wrapX
	});
	const spacing = Math.sqrt(
		(extentWidth(world.metadata.extent) * extentHeight(world.metadata.extent)) / order.length
	);
	return { cells, attributes, plateOf, density, plateAt, across, distance, source, spacing };
}

/** Cells of a field that are no lower than any of their eight neighbours and at least `floor`. */
function peaks(field: Float32Array, width: number, height: number, floor: number): number[] {
	const found: number[] = [];
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const value = field[i]!;
			if (value < floor) continue;
			let highest = true;
			for (let dr = -1; dr <= 1 && highest; dr++) {
				for (let dc = -1; dc <= 1; dc++) {
					const r = row + dr;
					const c = col + dc;
					if ((!dr && !dc) || r < 0 || r >= height || c < 0 || c >= width) continue;
					if (field[r * width + c]! > value) {
						highest = false;
						break;
					}
				}
			}
			if (highest) found.push(i);
		}
	}
	return found;
}

describe('arc volcanoes', () => {
	it('stand behind ocean-ocean boundaries, on the plate that does not sink', async () => {
		const world = await upToTectonics(createWorld({ seed: 'bench-1' }));
		const arcs = world.fields.get(FIELD_ARC_RELIEF)!;
		const b = boundaries(world);
		const found = peaks(arcs.data, arcs.width, arcs.height, 0.2);
		expect(found.length).toBeGreaterThan(3);
		for (const i of found) {
			const s = b.source[i]!;
			const p = b.plateAt(i)!;
			const seedRegion = b.cells.data[s]!;
			const otherRegion = b.across[s]!;
			const own = b.plateOf[seedRegion] === p ? seedRegion : otherRegion;
			const other = own === seedRegion ? otherRegion : seedRegion;
			// Both sides oceanic, this one the lighter, within a belt width.
			expect(b.attributes[own]!.land).toBe(false);
			expect(b.attributes[other]!.land).toBe(false);
			expect(b.density(b.plateOf[own]!)).toBeLessThan(b.density(b.plateOf[other]!));
			expect(b.distance[i]!).toBeLessThanOrEqual(b.spacing);
		}
	});

	it('stays on the plate of a nearby volcano, never spilling onto the plate that sinks', async () => {
		const world = await upToTectonics(createWorld({ seed: 'bench-1' }));
		const arcs = world.fields.get(FIELD_ARC_RELIEF)!;
		const b = boundaries(world);
		const lattice = new Lattice(world.metadata.extent, arcs.width, arcs.height);
		const centres = peaks(arcs.data, arcs.width, arcs.height, 1e-3).map((i) => ({
			position: lattice.centre(i),
			plate: b.plateAt(i)
		}));
		// A cone reaches CUTOFF radii: a quarter of a region spacing, or 1.5 cells.
		const cell = Math.max(
			extentHeight(world.metadata.extent) / arcs.height,
			extentWidth(world.metadata.extent) / arcs.width
		);
		const reach = CUTOFF * Math.max(0.25 * b.spacing, 1.5 * cell) * 1.01;
		for (let i = 0; i < arcs.data.length; i++) {
			if (arcs.data[i]! <= 0) continue;
			const here = lattice.centre(i);
			const plate = b.plateAt(i);
			const near = centres.some(
				(c) => c.plate === plate && arc(here[0], here[1], c.position[0], c.position[1]) <= reach
			);
			expect(near, `cell ${i}`).toBe(true);
		}
	});

	it('rises into separate volcanoes, with low ground between neighbours', async () => {
		const world = await upToTectonics(createWorld({ seed: 'bench-1' }));
		const arcs = world.fields.get(FIELD_ARC_RELIEF)!;
		const lattice = new Lattice(world.metadata.extent, arcs.width, arcs.height);
		const found = peaks(arcs.data, arcs.width, arcs.height, 0.2);
		const b = boundaries(world);
		let pairs = 0;
		for (const i of found) {
			const a = lattice.centre(i);
			// Its nearest neighbouring peak on the same plate.
			let nearest = -1;
			let best = Infinity;
			for (const j of found) {
				if (j === i || b.plateAt(j) !== b.plateAt(i)) continue;
				const c = lattice.centre(j);
				const d = arc(a[0], a[1], c[0], c[1]);
				if (d < best) {
					best = d;
					nearest = j;
				}
			}
			if (nearest < 0 || best > b.spacing) continue;
			const c = lattice.centre(nearest);
			const middle: Position = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
			const saddle = arcs.data[lattice.cellAt(middle[0], middle[1])]!;
			expect(saddle).toBeLessThan(0.5 * Math.max(arcs.data[i]!, arcs.data[nearest]!));
			pairs++;
		}
		expect(pairs).toBeGreaterThan(0);
	});

	it('grows taller the harder the boundary closes', () => {
		const lattice = new Lattice({ minX: 0, minY: 0, maxX: 40, maxY: 10 }, 400, 100);
		const axis = (strength: number) =>
			Array.from({ length: 400 }, (_, col) => ({ cell: 50 * 400 + col, strength }));
		const slow = placeArcVolcanoes(axis(0.3), lattice, 0.4, rngFromString('arcs'));
		const fast = placeArcVolcanoes(axis(0.6), lattice, 0.4, rngFromString('arcs'));
		expect(slow.length).toBeGreaterThan(5);
		expect(fast.map((v) => v.cell)).toEqual(slow.map((v) => v.cell));
		const mean = (list: { height: number }[]) =>
			list.reduce((sum, v) => sum + v.height, 0) / list.length;
		expect(mean(fast)).toBeCloseTo(2 * mean(slow), 6);
	});

	it('places volcanoes along an axis at least two cone radii apart', () => {
		const lattice = new Lattice({ minX: 0, minY: 0, maxX: 40, maxY: 10 }, 400, 100);
		const axis = Array.from({ length: 400 }, (_, col) => ({ cell: 50 * 400 + col, strength: 1 }));
		const volcanoes = placeArcVolcanoes(axis, lattice, 0.4, rngFromString('gaps'));
		const xs = volcanoes.map((v) => v.position[0]).sort((a, b) => a - b);
		for (let k = 1; k < xs.length; k++) expect(xs[k]! - xs[k - 1]!).toBeGreaterThanOrEqual(0.8);
		// Irregular, not evenly spaced.
		const gaps = xs.slice(1).map((x, k) => x - xs[k]!);
		expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.1);
	});

	it('disappears once the plates stop converging', async () => {
		const world = await upToTectonics(createWorld({ seed: 'bench-1' }));
		const arcs = world.fields.get(FIELD_ARC_RELIEF)!;
		expect(arcs.data.some((v) => v > 0)).toBe(true);
		for (const plateId of world.graphs.get(GRAPH_PLATES)!.nodes()) {
			recordEdit(world, {
				kind: 'setPlateMotion',
				target: ARTIFACT_PLATES,
				plateId,
				speed: 0,
				heading: 0
			});
		}
		invalidateDownstream(world, ARTIFACT_PLATES);
		await upToTectonics(world);
		expect(world.fields.get(FIELD_ARC_RELIEF)!.data.every((v) => v === 0)).toBe(true);
	});

	it('is the same from the same seed', async () => {
		const a = await upToTectonics(createWorld({ seed: 'bench-2' }));
		const b = await upToTectonics(createWorld({ seed: 'bench-2' }));
		expect(Array.from(a.fields.get(FIELD_ARC_RELIEF)!.data)).toEqual(
			Array.from(b.fields.get(FIELD_ARC_RELIEF)!.data)
		);
	});
});
