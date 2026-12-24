import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit, setStepParameter } from '../../src/lib/world/model/world.js';
import {
	artifactState,
	invalidateDownstream,
	orderedSteps,
	runStale,
	runStep
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_LAND_MASK,
	FIELD_BIOME,
	FIELD_DELTA_LAND,
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	FIELD_REGION_CELLS,
	GRAPH_CONTROL_POINTS,
	GRAPH_PLATES,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import type { PlateAttributes } from '../../src/lib/world/generation/steps/plates.js';
import { pointInRing } from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { ControlPointId } from '../../src/lib/world/model/ids.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';
import { BIOMES, BIOME_INDEX } from '../../src/lib/world/biome/biomes.js';
import { rasterizeRegions, regionOrder } from '../../src/lib/world/generation/regionRaster.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { countEdges, landmasses } from '../../src/lib/world/generation/continentalIslands.js';

function regionOwners(world: World, width: number, height: number): Int32Array {
	const extent = world.metadata.extent;
	return rasterizeRegions(
		world,
		world.graphs.get(GRAPH_REGIONS)!,
		extent,
		width,
		height,
		gridGeometry(extent, width, height).wrapX
	);
}

async function generate(seed: string, tune: (world: World) => void = () => {}): Promise<World> {
	const world = createWorld({ seed });
	tune(world);
	await runStale(world);
	return world;
}

function mask(world: World): Float32Array {
	return world.fields.get(FIELD_LAND_MASK)!.data as Float32Array;
}

function differing(a: Float32Array, b: Float32Array): number {
	let count = 0;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count += 1;
	return count / a.length;
}

describe('land drawn from the regions', () => {
	it('changes the land when the number of control points changes', async () => {
		// The complaint this answers: the control points used to shape only the
		// overlay, and 40 points or 600 gave the same continents cell for cell.
		const few = await generate('regions-land', (w) =>
			setStepParameter(w, 'controlPoints', 'count', 40)
		);
		const many = await generate('regions-land', (w) =>
			setStepParameter(w, 'controlPoints', 'count', 600)
		);
		expect(differing(mask(few), mask(many))).toBeGreaterThan(0.05);
	});

	it('puts each region on the side of the coast it was classified on', async () => {
		const world = await generate('regions-land', (w) => {
			setStepParameter(w, 'landMask', 'regionInfluence', 1);
			setStepParameter(w, 'landMask', 'coastRoughness', 0);
		});
		const field = world.fields.get(FIELD_LAND_MASK)!;
		const { extent } = world.metadata;
		let agree = 0;
		let total = 0;
		world.graphs.get(GRAPH_REGIONS)!.forEachNode((_id, raw) => {
			const region = raw as unknown as RegionAttributes;
			const [x, y] = region.site ?? region.centroid;
			const col = Math.floor(((x - extent.minX) / (extent.maxX - extent.minX)) * field.width);
			const row = Math.floor(((y - extent.minY) / (extent.maxY - extent.minY)) * field.height);
			const cell = field.data[row * field.width + col]! > 0.5;
			total += 1;
			if (cell === Boolean(region.land)) agree += 1;
		});
		// Only regions a cell or two across can be smoothed away.
		expect(agree / total).toBeGreaterThan(0.95);
	});

	it('reproduces the noise-only coast at zero influence', async () => {
		const a = await generate('regions-land', (w) => {
			setStepParameter(w, 'landMask', 'regionInfluence', 0);
			setStepParameter(w, 'landMask', 'coastRoughness', 0);
			setStepParameter(w, 'controlPoints', 'count', 40);
		});
		const b = await generate('regions-land', (w) => {
			setStepParameter(w, 'landMask', 'regionInfluence', 0);
			setStepParameter(w, 'landMask', 'coastRoughness', 0);
			setStepParameter(w, 'controlPoints', 'count', 600);
		});
		expect(differing(mask(a), mask(b))).toBe(0);
	});

	it('moves the coast when a control point is dragged', async () => {
		const world = await generate('regions-land');
		const before = mask(world).slice();
		const points = world.graphs.get(GRAPH_CONTROL_POINTS)!;
		const id = points.nodes()[0]! as ControlPointId;
		const { extent } = world.metadata;
		// Across the map from where it was: the region it makes is reclassified
		// at its new site and redrawn there.
		const x = points.getNodeAttribute(id, 'x') as number;
		const y = points.getNodeAttribute(id, 'y') as number;
		recordEdit(world, {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId: id,
			x: extent.minX + extent.maxX - x,
			y: extent.minY + extent.maxY - y
		});
		invalidateDownstream(world, ARTIFACT_CONTROL_POINTS);
		await runStale(world);
		expect(differing(before, mask(world))).toBeGreaterThan(0);
	});

	it('is deterministic', async () => {
		const a = await generate('regions-land');
		const b = await generate('regions-land');
		expect(differing(mask(a), mask(b))).toBe(0);
	});

	it('is the same whatever the islands', async () => {
		const landOf = (world: World) =>
			new Map(
				world.graphs
					.require(GRAPH_REGIONS)
					.mapNodes((id, a) => [id, (a as unknown as RegionAttributes).land] as const)
			);
		const base = await generate('regions-land', (w) => {
			setStepParameter(w, 'height', 'coastalIslands', 0);
			setStepParameter(w, 'height', 'hotspotIslands', false);
		});
		for (const [coastal, volcanic] of [
			[1, false],
			[0, true],
			[1, true]
		] as const) {
			const world = await generate('regions-land', (w) => {
				setStepParameter(w, 'height', 'coastalIslands', coastal);
				setStepParameter(w, 'height', 'hotspotIslands', volcanic);
			});
			expect(mask(world)).toEqual(mask(base));
			expect(landOf(world)).toEqual(landOf(base));
		}
	});
});

describe('region biomes', () => {
	it('gives each land region the biome most of its land is', async () => {
		const world = await generate('region-biomes');
		const biome = world.fields.get(FIELD_BIOME)!;
		const land = world.fields.get(FIELD_LAND_MASK)!;
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const { extent } = world.metadata;
		// Recount over the region polygons, rasterised the way the stage
		// does, but without weighting cells by the ground they cover.
		const owner = regionOwners(world, biome.width, biome.height);
		const order = regionOrder(regions);
		const tallies = new Map<string, Map<number, number>>();
		for (let r = 0; r < biome.height; r++) {
			const y = extent.minY + ((r + 0.5) / biome.height) * (extent.maxY - extent.minY);
			for (let c = 0; c < biome.width; c++) {
				const x = extent.minX + ((c + 0.5) / biome.width) * (extent.maxX - extent.minX);
				const i = r * biome.width + c;
				if (land.sample(x, y) < 0.5 || owner[i]! < 0) continue;
				const id = order[owner[i]!]!;
				const tally = tallies.get(id) ?? new Map<number, number>();
				tally.set(biome.data[i]!, (tally.get(biome.data[i]!) ?? 0) + 1);
				tallies.set(id, tally);
			}
		}
		let checked = 0;
		let agree = 0;
		regions.forEachNode((id, raw) => {
			const a = raw as unknown as RegionAttributes;
			const tally = tallies.get(id);
			if (!a.land || !tally) return;
			const [top] = [...tally].sort((p, q) => q[1] - p[1])[0]!;
			checked += 1;
			if (a.biome === BIOMES[top]!.id && a.landBiome === a.biome) agree += 1;
		});
		expect(checked).toBeGreaterThan(20);
		// The stage weights cells by the ground they cover, this recount does
		// not, so a near tie can go either way.
		expect(agree / checked).toBeGreaterThan(0.9);
	});

	it('gives a land biome to sea regions the coast puts land in, and to no others', async () => {
		const world = await generate('region-biomes');
		world.graphs.get(GRAPH_REGIONS)!.forEachNode((_id, raw) => {
			const a = raw as unknown as RegionAttributes;
			if (a.landBiome) expect(BIOMES.some((b) => b.id === a.landBiome)).toBe(true);
			if (a.land) expect(a.landBiome).toBeTruthy();
		});
	});

	it('draws biome borders cell by cell by default', async () => {
		const world = await generate('region-biomes');
		expect(world.pipeline.stepParams.biomes?.shapes ?? 'cells').toBe('cells');
		expect(landCellsOffTheirRegionBiome(world)).toBeGreaterThan(0.02);
	});

	it('gives all the land of a region its biome when biomes follow regions', async () => {
		const world = await generate('region-biomes', (w) =>
			setStepParameter(w, 'biomes', 'shapes', 'regions')
		);
		expect(landCellsOffTheirRegionBiome(world)).toBe(0);
		// Sea ice still follows the cold, not the regions.
		const cells = await generate('region-biomes');
		const ice = BIOME_INDEX.seaIce;
		const iceOf = (w: World) =>
			(w.fields.get(FIELD_BIOME)!.data as Float32Array).filter((v) => v === ice).length;
		expect(iceOf(world)).toBe(iceOf(cells));
	});
});

/** Share of land cells whose biome is not their region's land biome. */
function landCellsOffTheirRegionBiome(world: World): number {
	const biome = world.fields.get(FIELD_BIOME)!;
	const land = world.fields.get(FIELD_LAND_MASK)!;
	const regions = world.graphs.get(GRAPH_REGIONS)!;
	const order = regionOrder(regions);
	const owner = regionOwners(world, biome.width, biome.height);
	const { extent } = world.metadata;
	let landCells = 0;
	let off = 0;
	for (let r = 0; r < biome.height; r++) {
		const y = extent.minY + ((r + 0.5) / biome.height) * (extent.maxY - extent.minY);
		for (let c = 0; c < biome.width; c++) {
			const x = extent.minX + ((c + 0.5) / biome.width) * (extent.maxX - extent.minX);
			const i = r * biome.width + c;
			if (land.sample(x, y) < 0.5 || owner[i]! < 0) continue;
			const a = regions.getNodeAttributes(order[owner[i]!]!) as unknown as RegionAttributes;
			if (!a.landBiome) continue;
			landCells += 1;
			if (BIOMES[biome.data[i]!]!.id !== a.landBiome) off += 1;
		}
	}
	return off / landCells;
}

describe('closed edges', () => {
	/** Land cells on the outermost rows and columns of the mask. */
	function landOnFrame(world: World): number {
		const field = world.fields.get(FIELD_LAND_MASK)!;
		const { width, height } = field;
		let count = 0;
		for (let r = 0; r < height; r++) {
			for (let c = 0; c < width; c++) {
				if (r !== 0 && c !== 0 && r !== height - 1 && c !== width - 1) continue;
				if (field.data[r * width + c]! >= 0.5) count += 1;
			}
		}
		return count;
	}

	it('ends every continent on a coast of its own, inside the frame', async () => {
		let open = 0;
		for (const seed of ['atlas-01', 'edge-1', 'edge-2', 'edge-3']) {
			const closed = await generate(seed);
			expect(landOnFrame(closed), seed).toBe(0);
			const cut = await generate(seed, (w) =>
				setStepParameter(w, 'landMask', 'closedEdges', false)
			);
			open += landOnFrame(cut);
		}
		// Without it the frame does cut land, on at least one of these worlds.
		expect(open).toBeGreaterThan(0);
	}, 60_000);

	it('stops the headlands that bent borders carry to the frame', async () => {
		/** The land mask alone, on the grid where each of these worlds reaches the frame. */
		const maskOf = async (seed: string, roughness: number, off: boolean) => {
			const world = createWorld({ seed });
			setStepParameter(world, 'height', 'resolution', 256);
			setStepParameter(world, 'landMask', 'coastRoughness', roughness);
			setStepParameter(world, 'height', 'islandsOffEdges', off);
			for (const step of orderedSteps()) {
				await runStep(world, step.id);
				if (step.id === 'landMask') break;
			}
			return world;
		};
		for (const [seed, roughness] of [
			['frame-10', 0.5],
			['frame-56', 0.5],
			['frame-56', 1]
		] as const) {
			const cut = await maskOf(seed, roughness, false);
			const whole = await maskOf(seed, roughness, true);
			expect(landOnFrame(cut), seed).toBeGreaterThan(0);
			expect(landOnFrame(whole), seed).toBe(0);
			// It only takes land away, and only near the frame.
			const before = mask(cut);
			const after = mask(whole);
			const { width, height } = cut.fields.get(FIELD_LAND_MASK)!;
			const { extent } = cut.metadata;
			const spanX = extent.maxX - extent.minX;
			const spanY = extent.maxY - extent.minY;
			const band = 0.6 * Math.sqrt((spanX * spanY) / cut.graphs.get(GRAPH_REGIONS)!.order);
			for (let i = 0; i < before.length; i++) {
				if (before[i] === after[i]) continue;
				expect(after[i], `${seed} cell ${i}`).toBe(0);
				const row = Math.floor(i / width);
				const col = i % width;
				const inward = Math.min(
					(Math.min(col, width - 1 - col) / width) * spanX,
					(Math.min(row, height - 1 - row) / height) * spanY
				);
				expect(inward, `${seed} cell ${i}`).toBeLessThan(band);
			}
		}
	}, 60_000);

	it('keeps every island off the frame, where open edges cut some', async () => {
		/** Island cells on the frame and one cell in, where a shore shaved along it would run. */
		const islandsByFrame = async (world: World) => {
			for (const step of orderedSteps()) {
				if (step.outputs.some((o) => artifactState(world, o) !== 'valid')) {
					await runStep(world, step.id);
				}
				// The islands rise in the height stage: nothing after it is needed.
				if (step.id === 'height') break;
			}
			const { width, height, data } = world.fields.get(FIELD_ISLANDS)!;
			const found = [0, 0];
			for (let i = 0; i < data.length; i++) {
				const row = Math.floor(i / width);
				const col = i % width;
				const inward = Math.min(row, col, height - 1 - row, width - 1 - col);
				if (data[i] && inward <= 1) found[inward]! += 1;
			}
			return found;
		};
		// Worlds with hotspot and arc volcanoes standing on the edge.
		for (const seed of ['frame-7', 'frame-16']) {
			const world = createWorld({ seed });
			setStepParameter(world, 'height', 'resolution', 256);
			expect(await islandsByFrame(world), seed).toEqual([0, 0]);
			setStepParameter(world, 'height', 'islandsOffEdges', false);
			expect((await islandsByFrame(world))[0], seed).toBeGreaterThan(0);
			setStepParameter(world, 'height', 'islandsOffEdges', true);
			setStepParameter(world, 'landMask', 'closedEdges', false);
			expect((await islandsByFrame(world))[0], seed).toBeGreaterThan(0);
		}
	}, 60_000);

	it('still lets a region on the edge be made land by hand', async () => {
		const world = await generate('atlas-01');
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const { extent } = world.metadata;
		let edgeRegion = '';
		regions.forEachNode((id, raw) => {
			const a = raw as unknown as RegionAttributes;
			if (!edgeRegion && a.site[0] - extent.minX < 1.5) edgeRegion = id;
		});
		expect(edgeRegion).not.toBe('');
		expect(regions.getNodeAttribute(edgeRegion, 'land')).toBe(false);
		recordEdit(world, {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId: edgeRegion as `rg_${string}`,
			land: true
		});
		expect(world.graphs.get(GRAPH_REGIONS)!.getNodeAttribute(edgeRegion, 'land')).toBe(true);
		expect(landOnFrame(world)).toBeGreaterThan(0);
	});
});

describe('continental islands and overrides', () => {
	it('narrows a strait without closing it when its island is made land by hand', async () => {
		const world = createWorld({ seed: 'straits-overridden' });
		setStepParameter(world, 'landMask', 'continentalIslands', 1);
		for (const step of ['controlPoints', 'regions', 'landMask']) await runStep(world, step);
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const order = regionOrder(regions);
		const field = world.fields.get(FIELD_REGION_CELLS)!;
		const cells = Int32Array.from(field.data);
		const { width, height } = field;
		const land = order.map((id) => regions.getNodeAttribute(id, 'land') === true);
		const landmassOf = landmasses(countEdges({ cells, width, height, wrapX: false }, land), land);
		const groupOf = order.map((id) => regions.getNodeAttribute(id, 'continentalIsland'));
		const groups = new Set(groupOf.filter((g) => typeof g === 'number'));
		expect(groups.size).toBeGreaterThan(0);

		let narrowed = 0;
		for (const group of groups) {
			const island = order.flatMap((_, r) => (groupOf[r] === group ? [r] : []));
			const mass = landmassOf[island[0]!]!;
			const inIsland = (i: number) => cells[i]! >= 0 && groupOf[cells[i]!] === group;
			const inRest = (i: number) => {
				const r = cells[i]!;
				return r >= 0 && landmassOf[r] === mass && groupOf[r] !== group;
			};
			const mask = () => world.fields.get(FIELD_LAND_MASK)!.data;
			/** Sea cells of the island's own regions: its side of the strait, and its bays. */
			const seaOnIsland = () => mask().reduce((n, v, i) => n + (v < 0.5 && inIsland(i) ? 1 : 0), 0);
			/** Whether a path of land cells, diagonals included, joins the island to its mainland. */
			const joined = () => {
				const m = mask();
				const seen = new Uint8Array(m.length);
				const stack: number[] = [];
				for (let i = 0; i < m.length; i++) {
					if (inIsland(i) && m[i]! > 0.5) {
						seen[i] = 1;
						stack.push(i);
					}
				}
				while (stack.length > 0) {
					const i = stack.pop()!;
					if (inRest(i)) return true;
					const row = Math.floor(i / width);
					const col = i - row * width;
					for (let dr = -1; dr <= 1; dr++) {
						for (let dc = -1; dc <= 1; dc++) {
							const r = row + dr;
							const c = col + dc;
							if (r < 0 || r >= height || c < 0 || c >= width) continue;
							const j = r * width + c;
							if (!seen[j] && m[j]! > 0.5) {
								seen[j] = 1;
								stack.push(j);
							}
						}
					}
				}
				return false;
			};

			expect(joined()).toBe(false);
			const before = seaOnIsland();
			for (const r of island) {
				recordEdit(world, {
					kind: 'overrideRegionLandState',
					target: ARTIFACT_LAND_MASK,
					regionId: order[r] as `rg_${string}`,
					land: true
				});
			}
			expect(seaOnIsland()).toBeLessThanOrEqual(before);
			if (seaOnIsland() < before) narrowed += 1;
			expect(joined()).toBe(false);
		}
		// The stamp fills the island's side of most straits.
		expect(narrowed).toBeGreaterThan(groups.size / 2);
	});
});

describe('overrides and the crust', () => {
	/** Cells of the mask's grid whose centre lies in a region's own polygon. */
	function polygonCells(world: World, regionId: string): number[] {
		const regions = world.graphs.require(GRAPH_REGIONS);
		const geometryId = regions.getNodeAttribute(regionId, 'geometryId') as string;
		const ring = world.geometries.require(geometryId).coordinates[0] as Position[];
		const { width, height, extent } = world.fields.require(FIELD_LAND_MASK);
		const cells: number[] = [];
		for (let row = 0; row < height; row++) {
			const y = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
			for (let col = 0; col < width; col++) {
				const x = extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX);
				if (pointInRing(ring, x, y)) cells.push(row * width + col);
			}
		}
		return cells;
	}

	/** The land area the plates are made of: continental crust, as they see it. */
	function continentalArea(world: World): number {
		let area = 0;
		world.graphs.require(GRAPH_PLATES).forEachNode((_id, raw) => {
			const plate = raw as unknown as PlateAttributes;
			area += plate.surfaceArea * plate.landShare;
		});
		return area;
	}

	/** A region of the given state, away from the frame, with a fair number of cells. */
	function pick(world: World, land: boolean): string {
		const regions = world.graphs.require(GRAPH_REGIONS);
		const { extent } = world.metadata;
		const found = regions.nodes().find((id) => {
			const a = regions.getNodeAttributes(id) as unknown as RegionAttributes;
			const [x, y] = a.site;
			const inside =
				x - extent.minX > 5 && extent.maxX - x > 5 && y - extent.minY > 5 && extent.maxY - y > 5;
			return a.land === land && inside && polygonCells(world, id).length >= 20;
		});
		expect(found, `a ${land ? 'land' : 'sea'} region`).toBeDefined();
		return found!;
	}

	it('makes continental crust, and land above the sea, of a sea region set to land', async () => {
		const world = await generate('override-crust');
		const regionId = pick(world, false);
		const area = (
			world.graphs.require(GRAPH_REGIONS).getNodeAttributes(regionId) as unknown as RegionAttributes
		).surfaceArea;
		const before = continentalArea(world);
		recordEdit(world, {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId: regionId as `rg_${string}`,
			land: true
		});
		// As the editor does: the mask stays valid, what follows it regenerates.
		invalidateDownstream(world, ARTIFACT_LAND_MASK);
		await runStale(world);
		expect(continentalArea(world) - before).toBeGreaterThan(area * 0.9);
		const cells = polygonCells(world, regionId);
		const landMask = mask(world);
		const elevation = world.fields.require(FIELD_HEIGHT).data;
		const onMask = cells.filter((i) => landMask[i]! >= 0.5);
		// Only a continental island's strait may keep sea in it.
		expect(onMask.length).toBeGreaterThan(cells.length * 0.8);
		for (const i of onMask) expect(elevation[i]!, `cell ${i}`).toBeGreaterThan(0);
	}, 300_000);

	it('sinks a land region set to sea into oceanic crust below the sea', async () => {
		const world = await generate('override-crust');
		const regionId = pick(world, true);
		const area = (
			world.graphs.require(GRAPH_REGIONS).getNodeAttributes(regionId) as unknown as RegionAttributes
		).surfaceArea;
		const before = continentalArea(world);
		recordEdit(world, {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId: regionId as `rg_${string}`,
			land: false
		});
		// As the editor does: the mask stays valid, what follows it regenerates.
		invalidateDownstream(world, ARTIFACT_LAND_MASK);
		await runStale(world);
		expect(before - continentalArea(world)).toBeGreaterThan(area * 0.9);
		const landMask = mask(world);
		const elevation = world.fields.require(FIELD_HEIGHT).data;
		// Neighbours' rivers may build delta lobes into the new sea.
		const lobes = world.fields.require(FIELD_DELTA_LAND).data;
		const islands = world.fields.require(FIELD_ISLANDS).data;
		for (const i of polygonCells(world, regionId)) {
			expect(landMask[i], `mask at ${i}`).toBe(0);
			if (islands[i]! < 0.5 && !lobes[i]) expect(elevation[i]!, `cell ${i}`).toBeLessThanOrEqual(0);
		}
	}, 300_000);
});
