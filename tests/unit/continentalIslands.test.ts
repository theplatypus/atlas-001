import { beforeAll, describe, expect, it } from 'vitest';
import Graph from 'graphology';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStep } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	FIELD_REGION_CELLS,
	GRAPH_REGIONS,
	spansGlobe
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import {
	MAX_GROUP_REGIONS,
	NECK_SHARE,
	chooseCandidates,
	countEdges,
	cutsFor,
	drawCuts,
	growCandidates,
	islandCandidates,
	landmasses,
	measureGroup,
	openStraits,
	straitDistance
} from '../../src/lib/world/generation/continentalIslands.js';
import type {
	IslandCandidate,
	IslandCuts,
	RegionRaster
} from '../../src/lib/world/generation/continentalIslands.js';
import { chamferDistance } from '../../src/lib/world/generation/distanceField.js';
import { regionOrder } from '../../src/lib/world/generation/regionRaster.js';
import { RngSource } from '../../src/lib/world/generation/rng.js';
import { lonLatGrid } from '../../src/lib/world/fields/grid.js';

const SEA = 0;

/** A bounded grid of square cells. */
const flat = (width: number, height: number) =>
	lonLatGrid({ minX: 0, minY: 0, maxX: width, maxY: height }, width, height);

/** A raster of `width` x `height` sea, with rectangles of regions painted on it. */
function paint(
	width: number,
	height: number,
	rects: Array<[region: number, x0: number, y0: number, x1: number, y1: number]>
): RegionRaster {
	const cells = new Int32Array(width * height).fill(SEA);
	for (const [region, x0, y0, x1, y1] of rects) {
		for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells[y * width + x] = region;
	}
	return { cells, grid: flat(width, height) };
}

/**
 * A mainland of nine regions, 1 to 9, in a 3 x 3 block (5 in the middle,
 * inland); a peninsula tip, 10, on a one-cell neck off 6; a lobe of two tall
 * regions, 11 and 12, side by side on a two-cell neck off 8; and a lone
 * island, 13.
 */
function mainland(): { raster: RegionRaster; land: boolean[] } {
	const rects: Array<[number, number, number, number, number]> = [];
	for (let by = 0; by < 3; by++) {
		for (let bx = 0; bx < 3; bx++) {
			rects.push([1 + by * 3 + bx, 1 + 4 * bx, 1 + 3 * by, 4 + 4 * bx, 3 + 3 * by]);
		}
	}
	rects.push([10, 13, 5, 13, 5], [10, 14, 4, 16, 6]);
	rects.push([11, 6, 10, 6, 10], [11, 4, 11, 6, 16]);
	rects.push([12, 7, 10, 7, 10], [12, 7, 11, 9, 16]);
	rects.push([13, 13, 12, 16, 16]);
	const land = Array.from({ length: 14 }, (_, r) => r !== SEA);
	return { raster: paint(18, 18, rects), land };
}

/** The cuts the land mask stage made in a world, worked out again from what it stored. */
function cutsOf(world: World, amount: number) {
	const regions = world.graphs.get(GRAPH_REGIONS)!;
	const order = regionOrder(regions);
	const field = world.fields.get(FIELD_REGION_CELLS)!;
	const raster: RegionRaster = {
		cells: Int32Array.from(field.data),
		grid: field.grid
	};
	const land = order.map((id) => regions.getNodeAttribute(id, 'land') === true);
	const { candidates, landmassOf } = islandCandidates(raster, land);
	const cut = drawCuts(candidates, order, amount, new RngSource(world.metadata.seed));
	return { order, raster, land, candidates, cut, cuts: cutsFor(cut, landmassOf) };
}

async function landMaskWorld(
	params: Record<string, unknown>,
	options: {
		seed?: string;
		preset?: string;
		reverseRegions?: boolean;
		resolution?: number;
		sampler?: string;
	} = {}
): Promise<World> {
	const world = createWorld({
		seed: options.seed ?? 'continental-islands',
		createdAt: '2026-12-21T00:00:00.000Z',
		extent: WORLD_PRESETS.find((p) => p.id === (options.preset ?? 'continent'))!.extent
	});
	for (const [key, value] of Object.entries(params)) {
		setStepParameter(world, 'landMask', key, value);
	}
	// The mask is drawn on the elevation's grid.
	if (options.resolution) setStepParameter(world, 'height', 'resolution', options.resolution);
	if (options.sampler) setStepParameter(world, 'controlPoints', 'sampler', options.sampler);
	await runStep(world, 'controlPoints');
	await runStep(world, 'regions');
	if (options.reverseRegions) {
		const graph = world.graphs.get(GRAPH_REGIONS)!;
		const reversed = new Graph({ type: graph.type, multi: graph.multi });
		for (const id of graph.nodes().reverse()) {
			reversed.addNode(id, { ...graph.getNodeAttributes(id) });
		}
		graph.forEachEdge((edge, attributes, source, target) =>
			reversed.addEdgeWithKey(edge, source, target, { ...attributes })
		);
		world.graphs.set(GRAPH_REGIONS, reversed);
	}
	await runStep(world, 'landMask');
	return world;
}

function maskOf(world: World): Float32Array {
	return world.fields.get(FIELD_LAND_MASK)!.data;
}

/** Whether `rest` holds a land cell an 8-connected land path reaches from a land cell of `group`. */
function joined(world: World, cuts: IslandCuts, raster: RegionRaster, group: number): boolean {
	const mask = maskOf(world);
	const { cells, grid } = raster;
	const { columns: width, rows: height } = grid;
	const wrapX = spansGlobe(world.metadata.extent);
	const rest = (i: number) => {
		const r = cells[i]!;
		return r >= 0 && cuts.landmassOf[r] === cuts.groupLandmass[group] && cuts.groupOf[r] !== group;
	};
	const seen = new Uint8Array(mask.length);
	const stack: number[] = [];
	for (let i = 0; i < mask.length; i++) {
		const r = cells[i]!;
		if (r >= 0 && cuts.groupOf[r] === group && mask[i]! > 0.5) {
			seen[i] = 1;
			stack.push(i);
		}
	}
	while (stack.length > 0) {
		const i = stack.pop()!;
		if (rest(i)) return true;
		const row = Math.floor(i / width);
		const col = i - row * width;
		for (let dr = -1; dr <= 1; dr++) {
			for (let dc = -1; dc <= 1; dc++) {
				const r = row + dr;
				let c = col + dc;
				if (r < 0 || r >= height) continue;
				if (c < 0 || c >= width) {
					if (!wrapX) continue;
					c = (c + width) % width;
				}
				const j = r * width + c;
				if (!seen[j] && mask[j]! > 0.5) {
					seen[j] = 1;
					stack.push(j);
				}
			}
		}
	}
	return false;
}

const key = (candidate: IslandCandidate) => candidate.regions.join(',');

describe('continental island candidates', () => {
	it('counts the edges regions share on the raster', () => {
		// A A B
		// A A B
		// C C C
		const raster: RegionRaster = {
			cells: Int32Array.from([0, 0, 1, 0, 0, 1, 2, 2, 2]),
			grid: flat(3, 3)
		};
		const counts = countEdges(raster, [true, true, false]);
		expect(counts.shared[0]!.get(1)).toBe(2);
		expect(counts.shared[1]!.get(0)).toBe(2);
		// Edges with the sea region C are sea edges, not shared ones.
		expect(counts.shared[0]!.has(2)).toBe(false);
		expect([...counts.boundary]).toEqual([4, 3, 3]);
		expect(counts.sea[0]).toBe(2);
		expect(counts.sea[1]).toBe(1);
	});

	it('wraps the edge count across the seam of a planet', () => {
		const raster: RegionRaster = {
			cells: Int32Array.from([0, 1]),
			grid: lonLatGrid({ minX: -180, minY: -85, maxX: 180, maxY: 85 }, 2, 1)
		};
		const counts = countEdges(raster, [true, true]);
		expect(counts.shared[0]!.get(1)).toBe(2);
	});

	it('finds a peninsula tip alone and a lobe as two regions, never an inland region', () => {
		const { raster, land } = mainland();
		const counts = countEdges(raster, land);
		expect(measureGroup(counts, land, [10])).toEqual({ neck: 1, outline: 14 });
		const found = growCandidates(counts, land).map(key);
		expect(found).toContain('10');
		expect(found).toContain('11,12');
		expect(found).not.toContain('11');
		expect(found).not.toContain('12');
		// 5 is inland; 13 is already an island.
		expect(found.some((k) => k.split(',').includes('5'))).toBe(false);
		expect(found.some((k) => k.split(',').includes('13'))).toBe(false);
	});

	it('keeps both ends of the mainland, apart', () => {
		const { raster, land } = mainland();
		const chosen = islandCandidates(raster, land).candidates.map(key);
		expect(chosen.sort()).toEqual(['10', '11,12']);
	});

	it('cuts nothing from a landmass of three regions', () => {
		const raster = paint(13, 5, [
			[1, 1, 1, 3, 3],
			[2, 4, 1, 7, 3],
			[3, 8, 1, 11, 3]
		]);
		const land = [false, true, true, true];
		const counts = countEdges(raster, land);
		expect(growCandidates(counts, land).map(key)).toContain('1');
		expect(islandCandidates(raster, land).candidates).toEqual([]);
	});

	it('never splits what remains of a landmass', () => {
		// 1 2 3 4 in a row, 3 x 1 cells each, with 2 on a long coast: 2 alone
		// would be a candidate, but taking it would split 1 from 3 and 4.
		const raster = paint(21, 9, [
			[1, 1, 4, 3, 4],
			[2, 4, 1, 12, 7],
			[3, 13, 4, 15, 4],
			[4, 16, 4, 18, 4]
		]);
		const land = [false, true, true, true, true];
		const counts = countEdges(raster, land);
		const two = measureGroup(counts, land, [2]);
		expect(two.neck).toBeLessThanOrEqual(two.outline * NECK_SHARE);
		const chosen = chooseCandidates(
			growCandidates(counts, land),
			counts,
			land,
			landmasses(counts, land)
		).map(key);
		expect(chosen).not.toContain('2');
	});

	it('chooses the same candidates whatever their order, none sharing a region', async () => {
		const world = await landMaskWorld({ continentalIslands: 1 });
		const { raster, land } = cutsOf(world, 1);
		const counts = countEdges(raster, land);
		const grown = growCandidates(counts, land);
		const landmassOf = landmasses(counts, land);
		const chosen = chooseCandidates(grown, counts, land, landmassOf);
		expect(chosen.length).toBeGreaterThan(2);
		const reversed = chooseCandidates(grown.slice().reverse(), counts, land, landmassOf);
		expect(reversed.map(key)).toEqual(chosen.map(key));
		const used = new Set<number>();
		for (const candidate of chosen) {
			expect(candidate.regions.length).toBeLessThanOrEqual(MAX_GROUP_REGIONS);
			for (const r of candidate.regions) {
				expect(used.has(r)).toBe(false);
				used.add(r);
			}
		}
	});

	it('draws the same land mask whatever the order of the region graph', async () => {
		const world = await landMaskWorld({ continentalIslands: 1 });
		const reversed = await landMaskWorld({ continentalIslands: 1 }, { reverseRegions: true });
		expect(Array.from(maskOf(reversed))).toEqual(Array.from(maskOf(world)));
	});
});

describe('continental straits', () => {
	it('opens a strait only on the land of the landmass cut', () => {
		const { raster, land } = mainland();
		const { candidates, landmassOf } = islandCandidates(raster, land);
		const cuts = cutsFor(candidates, landmassOf);
		const regionLand = Float32Array.from(raster.cells, (r) => (land[r] ? 1 : 0));
		const distance = straitDistance(raster, cuts, 1, 1);
		openStraits(regionLand, raster, cuts, distance, 1.5);
		let opened = 0;
		for (let i = 0; i < regionLand.length; i++) {
			const r = raster.cells[i]!;
			if (!land[r]) expect(regionLand[i]).toBe(0);
			else if (r === 13) expect(regionLand[i]).toBe(1);
			else if (regionLand[i] === 0) opened += 1;
		}
		expect(opened).toBeGreaterThan(0);
		// Both sides of each neck: the tip's connector and the mainland cell
		// next to it.
		expect(regionLand[5 * 18 + 13]).toBe(0);
		expect(regionLand[5 * 18 + 12]).toBe(0);
	});
});

describe('continental islands', () => {
	let none: World;
	let all: World;
	let some: World;
	let more: World;
	beforeAll(async () => {
		const worlds = await Promise.all(
			[0, 1, 0.3, 0.6].map((amount) => landMaskWorld({ continentalIslands: amount }))
		);
		[none, all, some, more] = worlds as [World, World, World, World];
	}, 60_000);

	it('cuts none at zero', () => {
		const counts = none.pipeline.provenance.landMask!.counts;
		expect(counts.continentalIslands).toBeUndefined();
		none.graphs.get(GRAPH_REGIONS)!.forEachNode((_id, attributes) => {
			expect(attributes.continentalIsland).toBeUndefined();
		});
		expect(cutsOf(none, 0).cut).toEqual([]);
	});

	it('reports the islands cut and the candidates', async () => {
		const world = await landMaskWorld({});
		const provenance = world.pipeline.provenance.landMask!;
		const { cut, candidates } = cutsOf(world, 0.5);
		expect(provenance.counts.continentalIslands).toBe(cut.length);
		expect(provenance.notes.join(' ')).toContain(`of ${candidates.length} candidate`);
	});

	it('cuts every candidate off at one', () => {
		const { cut, candidates, cuts, raster } = cutsOf(all, 1);
		expect(candidates.length).toBeGreaterThan(2);
		expect(cut.length).toBe(candidates.length);
		expect(all.pipeline.provenance.landMask!.counts.continentalIslands).toBe(cut.length);
		for (let group = 0; group < cut.length; group++) {
			expect(joined(all, cuts, raster, group)).toBe(false);
		}
	});

	it('only adds islands as the share rises', () => {
		const low = cutsOf(some, 0.3).cut.map(key);
		const high = cutsOf(more, 0.6).cut.map(key);
		expect(high.length).toBeGreaterThanOrEqual(low.length);
		for (const k of low) expect(high).toContain(k);
		expect(some.pipeline.provenance.landMask!.counts.continentalIslands).toBe(low.length);
	});

	it('holds sea between an island and its mainland along their whole border', () => {
		const { cuts, raster, cut } = cutsOf(all, 1);
		const mask = maskOf(all);
		const { cells, grid } = raster;
		const { columns: width, rows: height } = grid;
		let pairs = 0;
		for (let i = 0; i < cells.length; i++) {
			const a = cells[i]!;
			const group = a >= 0 ? cuts.groupOf[a]! : -1;
			if (group < 0) continue;
			const row = Math.floor(i / width);
			const col = i - row * width;
			for (const j of [
				col > 0 ? i - 1 : -1,
				col < width - 1 ? i + 1 : -1,
				row > 0 ? i - width : -1,
				row < height - 1 ? i + width : -1
			]) {
				if (j < 0) continue;
				const b = cells[j]!;
				if (b < 0 || cuts.landmassOf[b] !== cuts.groupLandmass[group] || cuts.groupOf[b] === group)
					continue;
				pairs += 1;
				expect(mask[i]! > 0.5 && mask[j]! > 0.5).toBe(false);
			}
		}
		expect(pairs).toBeGreaterThan(cut.length);
	});

	it('cuts only the ends of landmasses', () => {
		const { cut, raster, land, cuts } = cutsOf(all, 1);
		const counts = countEdges(raster, land);
		const size = new Map<number, number>();
		for (const mass of cuts.landmassOf) if (mass >= 0) size.set(mass, (size.get(mass) ?? 0) + 1);
		for (const candidate of cut) {
			const { neck, outline } = measureGroup(counts, land, candidate.regions);
			expect(neck).toBeGreaterThan(0);
			expect(neck).toBeLessThanOrEqual(outline * NECK_SHARE);
			const mass = cuts.landmassOf[candidate.regions[0]!]!;
			const taken = cut
				.filter((c) => cuts.landmassOf[c.regions[0]!] === mass)
				.reduce((sum, c) => sum + c.regions.length, 0);
			expect(size.get(mass)! - taken).toBeGreaterThan(candidate.regions.length);
		}
	});

	it('leaves every region its land state', () => {
		const landOf = (world: World) =>
			regionOrder(world.graphs.get(GRAPH_REGIONS)!).map((id) =>
				world.graphs.get(GRAPH_REGIONS)!.getNodeAttribute(id, 'land')
			);
		expect(landOf(all)).toEqual(landOf(none));
		const { cut, order } = cutsOf(all, 1);
		for (const candidate of cut) {
			for (const r of candidate.regions) {
				expect(all.graphs.get(GRAPH_REGIONS)!.getNodeAttribute(order[r]!, 'land')).toBe(true);
			}
		}
	});

	it('makes the same cuts from the same seed', async () => {
		const again = await landMaskWorld({ continentalIslands: 1 });
		expect(cutsOf(again, 1).cut.map(key)).toEqual(cutsOf(all, 1).cut.map(key));
		expect(Array.from(maskOf(again))).toEqual(Array.from(maskOf(all)));
	});

	it('keeps islands apart where the noise and the coast detail could bridge a strait', async () => {
		const rough = await landMaskWorld({
			continentalIslands: 1,
			regionInfluence: 0.5,
			coastRoughness: 1
		});
		const { cut, cuts, raster } = cutsOf(rough, 1);
		expect(cut.length).toBeGreaterThan(2);
		for (let group = 0; group < cut.length; group++) {
			expect(joined(rough, cuts, raster, group)).toBe(false);
		}
		const mask = maskOf(rough);
		const potential = rough.fields.get(FIELD_LAND_POTENTIAL)!.data;
		for (let i = 0; i < mask.length; i++) expect(potential[i]! > 0).toBe(mask[i]! > 0.5);
	});
});

describe('strait width', () => {
	/** The median width of each strait, in world units, by the regions of its island. */
	function widths(world: World): Map<string, number> {
		const { cut, cuts, raster } = cutsOf(world, 1);
		const mask = maskOf(world);
		const { cells, grid } = raster;
		const { columns: width, rows: height } = grid;
		const { extent } = world.metadata;
		const cellWidth = (extent.maxX - extent.minX) / width;
		const cellHeight = (extent.maxY - extent.minY) / height;
		const out = new Map<string, number>();
		cut.forEach((candidate, group) => {
			const inGroup = (i: number) => cells[i]! >= 0 && cuts.groupOf[cells[i]!] === group;
			const inRest = (i: number) => {
				const r = cells[i]!;
				return r >= 0 && cuts.landmassOf[r] === cuts.groupLandmass[group] && !inGroup(i);
			};
			const options = { width, height, cellWidth, cellHeight };
			const toIsland = chamferDistance((i) => inGroup(i) && mask[i]! > 0.5, options);
			const toMainland = chamferDistance((i) => inRest(i) && mask[i]! > 0.5, options);
			const across: number[] = [];
			for (let i = 0; i < cells.length; i++) {
				if (!inGroup(i) || mask[i]! > 0.5) continue;
				const col = i % width;
				const row = Math.floor(i / width);
				const border = [
					col > 0 ? i - 1 : -1,
					col < width - 1 ? i + 1 : -1,
					row > 0 ? i - width : -1,
					row < height - 1 ? i + width : -1
				].some((j) => j >= 0 && inRest(j));
				if (border) {
					across.push(toIsland[i]! + toMainland[i]! - Math.max(cellWidth, cellHeight));
				}
			}
			if (across.length < 5) return;
			across.sort((a, b) => a - b);
			out.set(key(candidate), across[Math.floor(across.length / 2)]!);
		});
		return out;
	}

	it('is about the same at two resolutions', async () => {
		// Pinned as it was before the Poisson-disc sampler: on many worlds one
		// strait or another differs by slightly more than a cell.
		const params = { continentalIslands: 1, straitWidth: 2 };
		const coarse = await landMaskWorld(params, { resolution: 512, sampler: 'dart' });
		const fine = await landMaskWorld(params, { resolution: 1024, sampler: 'dart' });
		const a = widths(coarse);
		const b = widths(fine);
		const { extent } = coarse.metadata;
		const coarseCell = (extent.maxX - extent.minX) / coarse.fields.get(FIELD_LAND_MASK)!.width;
		let compared = 0;
		for (const [k, w] of a) {
			const other = b.get(k);
			if (other === undefined) continue;
			compared += 1;
			expect(Math.abs(w - other), `strait of ${k}`).toBeLessThan(coarseCell);
		}
		expect(compared).toBeGreaterThan(2);
	}, 60_000);
});
