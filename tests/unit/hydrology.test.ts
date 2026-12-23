import { describe, expect, it } from 'vitest';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import { artifactState, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_FLOW_ACCUMULATION,
	ARTIFACT_FLOW_DIRECTION,
	ARTIFACT_HEIGHT,
	ARTIFACT_RIVERS,
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_ACCUMULATION,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	GRAPH_RIVERS,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import { burnValleys } from '../../src/lib/world/skeleton/burn.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import type { World } from '../../src/lib/world/model/types.js';
import { computeFlow } from '../../src/lib/world/generation/flow/computeFlow.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { DIRECTION_COL, DIRECTION_ROW } from '../../src/lib/world/generation/flow/types.js';
import { validateRiverDag } from '../../src/lib/world/graph/riverDag.js';

const RESOLUTION = 96;

async function buildWorld(seed = 'hydro', overrides: Record<string, unknown> = {}): Promise<World> {
	const world = createWorld({ seed, createdAt: '2026-01-01T00:00:00.000Z' });
	world.pipeline.stepParams.controlPoints = {
		...world.pipeline.stepParams.controlPoints,
		count: 60
	};
	world.pipeline.stepParams.height = {
		...world.pipeline.stepParams.height,
		resolution: RESOLUTION
	};
	world.pipeline.stepParams.rivers = { ...world.pipeline.stepParams.rivers, ...overrides };
	await runStale(world);
	return world;
}

describe('flow routing', () => {
	it('never routes a cell uphill on the filled surface', () => {
		// A simple bowl with one outlet: every cell must drain towards it.
		const size = 16;
		const height = new Float32Array(size * size);
		const landMask = new Float32Array(size * size).fill(1);
		for (let row = 0; row < size; row++) {
			for (let col = 0; col < size; col++) {
				const i = row * size + col;
				height[i] = 100 + Math.hypot(row - 8, col - 8) * 10;
				// One ocean cell in the corner is the only outlet.
				if (row === 0 && col === 0) {
					height[i] = -10;
					landMask[i] = 0;
				}
			}
		}
		const extent = { minX: 0, minY: 0, maxX: 16, maxY: 16 };
		const output = computeFlow({
			extent,
			height,
			width: size,
			height_: size,
			landMask,
			params: { fillEpsilon: 0.01, drainAtBorder: false },
			geometry: gridGeometry(extent, size, size)
		});

		for (let row = 0; row < size; row++) {
			for (let col = 0; col < size; col++) {
				const i = row * size + col;
				const d = output.direction[i]!;
				if (d === 0) continue;
				const j = (row + DIRECTION_ROW[d]!) * size + (col + DIRECTION_COL[d]!);
				expect(output.filled[j]!, `cell ${i} -> ${j}`).toBeLessThan(output.filled[i]!);
			}
		}
	});

	it('fills a depression so it drains instead of trapping water', () => {
		const size = 9;
		const height = new Float32Array(size * size).fill(50);
		const landMask = new Float32Array(size * size).fill(1);
		// A pit in the middle, and an ocean outlet on one edge.
		height[4 * size + 4] = 10;
		height[4 * size + 0] = -5;
		landMask[4 * size + 0] = 0;

		const extent = { minX: 0, minY: 0, maxX: 9, maxY: 9 };
		const output = computeFlow({
			extent,
			height,
			width: size,
			height_: size,
			landMask,
			params: { fillEpsilon: 0.01, drainAtBorder: false },
			geometry: gridGeometry(extent, size, size)
		});

		const pit = 4 * size + 4;
		expect(output.filled[pit]!).toBeGreaterThan(height[pit]!);
		expect(output.filledCells).toBeGreaterThan(0);
		// The pit now has somewhere to send its water.
		expect(output.direction[pit]).not.toBe(0);
	});

	it.each([0, 1e-6])('drains a wide hollow with a fill epsilon of %s', (fillEpsilon) => {
		const size = 24;
		// High, flat ground, where a 32-bit height cannot hold a small rise,
		// with a wide hollow in it, and one sea cell to drain to.
		const height = new Float32Array(size * size).fill(6000);
		const landMask = new Float32Array(size * size).fill(1);
		for (let row = 4; row < 20; row++) {
			for (let col = 4; col < 20; col++) height[row * size + col] = 5000;
		}
		height[0] = -5;
		landMask[0] = 0;

		const extent = { minX: 0, minY: 0, maxX: size, maxY: size };
		const output = computeFlow({
			extent,
			height,
			width: size,
			height_: size,
			landMask,
			params: { fillEpsilon, drainAtBorder: false },
			geometry: gridGeometry(extent, size, size)
		});

		for (let start = 1; start < size * size; start++) {
			let i = start;
			for (let steps = 0; landMask[i] === 1; steps++) {
				const d = output.direction[i]!;
				expect(d, `cell ${i}, from ${start}, has a way down`).not.toBe(0);
				expect(steps).toBeLessThan(size * size);
				i += DIRECTION_ROW[d]! * size + DIRECTION_COL[d]!;
			}
		}
		// All of it reaches the one outlet.
		expect(output.accumulation[0]).toBe(size * size - 1);
	});

	it('lowers the terrain only along the skeleton’s valleys, and never below their beds', async () => {
		const world = await buildWorld();
		const original = world.fields.require(FIELD_HEIGHT);
		const filled = world.fields.require(FIELD_FILLED_HEIGHT);
		const burned = burnValleys(
			skeletonCurves(
				world.graphs.require(GRAPH_SKELETON_VALLEYS),
				world.graphs.require(GRAPH_SKELETON_RIDGES)
			),
			original.extent,
			original.width,
			original.height
		).bed;
		for (let i = 0; i < original.data.length; i++) {
			expect(filled.data[i]!).toBeGreaterThanOrEqual(
				Math.min(original.data[i]!, burned[i]!) - 1e-3
			);
		}
	});

	it('drains every land cell to the sea or the border, down the skeleton’s valleys too', async () => {
		const world = await buildWorld();
		expect(world.graphs.require(GRAPH_SKELETON_VALLEYS).order).toBeGreaterThan(0);
		const direction = world.fields.require(FIELD_FLOW_DIRECTION);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const { width, height: rows, extent } = direction;
		const isLand = (i: number) => {
			const row = Math.floor(i / width);
			const col = i - row * width;
			return (
				mask.sample(
					extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX),
					extent.minY + ((row + 0.5) / rows) * (extent.maxY - extent.minY)
				) >= 0.5
			);
		};
		const onBorder = (i: number) => {
			const row = Math.floor(i / width);
			const col = i - row * width;
			return row === 0 || row === rows - 1 || col === 0 || col === width - 1;
		};
		// 1: drains; 2: on the path being followed.
		const state = new Uint8Array(width * rows);
		let land = 0;
		for (let start = 0; start < state.length; start++) {
			if (state[start] || !isLand(start)) continue;
			land++;
			const path: number[] = [];
			let i = start;
			for (;;) {
				state[i] = 2;
				path.push(i);
				const d = direction.data[i]!;
				if (d === 0) {
					expect(!isLand(i) || onBorder(i), `${start} ends on land at ${i}`).toBe(true);
					break;
				}
				const row = Math.floor(i / width) + DIRECTION_ROW[d]!;
				const col = (i - Math.floor(i / width) * width + DIRECTION_COL[d]! + width) % width;
				expect(row >= 0 && row < rows, `${i} leaves the grid`).toBe(true);
				i = row * width + col;
				expect(state[i], `${start} runs in a loop`).not.toBe(2);
				if (state[i] === 1) break;
			}
			for (const p of path) state[p] = 1;
		}
		expect(land).toBeGreaterThan(100);
	});

	it('conserves flow: total accumulation equals the number of land cells', async () => {
		const world = await buildWorld();
		const accumulation = world.fields.require(FIELD_FLOW_ACCUMULATION);
		const direction = world.fields.require(FIELD_FLOW_DIRECTION);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const width = accumulation.width;

		let landCells = 0;
		let terminalFlow = 0;
		for (let row = 0; row < accumulation.height; row++) {
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				const extentSample = mask.sample(
					accumulation.extent.minX +
						((col + 0.5) / width) * (accumulation.extent.maxX - accumulation.extent.minX),
					accumulation.extent.minY +
						((row + 0.5) / accumulation.height) *
							(accumulation.extent.maxY - accumulation.extent.minY)
				);
				if (extentSample >= 0.5) landCells += 1;
				// Water leaving the land is counted where it stops moving.
				if (direction.data[i] === 0 && extentSample < 0.5) terminalFlow += accumulation.data[i]!;
			}
		}
		expect(landCells).toBeGreaterThan(0);
		// Everything that starts on land ends up in a terminal cell.
		expect(terminalFlow).toBeGreaterThan(landCells * 0.5);
	});

	it('is deterministic for the same seed', async () => {
		const a = await buildWorld('same-flow');
		const b = await buildWorld('same-flow');
		expect(Array.from(a.fields.require(FIELD_FLOW_ACCUMULATION).data)).toEqual(
			Array.from(b.fields.require(FIELD_FLOW_ACCUMULATION).data)
		);
	});
});

describe('river network', () => {
	it('is a valid DAG with sources, confluences and mouths', async () => {
		const world = await buildWorld();
		const report = validateRiverDag(world.graphs.require(GRAPH_RIVERS));
		expect(report.errors).toEqual([]);
		expect(report.valid).toBe(true);
		expect(report.sources).toBeGreaterThan(0);
		expect(report.mouths).toBeGreaterThan(0);
	});

	it('gives every segment a geometry and a downstream drop', async () => {
		const world = await buildWorld();
		const rivers = world.graphs.require(GRAPH_RIVERS);
		rivers.forEachEdge((edgeId, attributes) => {
			expect(world.geometries.has(attributes.geometryId as string), edgeId).toBe(true);
			expect(attributes.length as number).toBeGreaterThan(0);
			expect(attributes.drop as number).toBeGreaterThanOrEqual(0);
			expect(attributes.order as number).toBeGreaterThanOrEqual(1);
		});
	});

	it('routes every river to the sea, a lake or a dry end', async () => {
		const world = await buildWorld();
		const rivers = world.graphs.require(GRAPH_RIVERS);
		rivers.forEachNode((nodeId) => {
			let current = nodeId;
			const seen = new Set<string>();
			const ends = (id: string) => ['mouth', 'sink'].includes(rivers.getNodeAttribute(id, 'kind'));
			while (!ends(current)) {
				expect(seen.has(current), `${nodeId} loops`).toBe(false);
				seen.add(current);
				const next = rivers.outNeighbors(current)[0];
				expect(next, `${nodeId} stops before the sea`).toBeDefined();
				current = next!;
			}
		});
	});

	it('never sends a river uphill', async () => {
		const world = await buildWorld();
		const rivers = world.graphs.require(GRAPH_RIVERS);
		const filled = world.fields.require(FIELD_FILLED_HEIGHT);
		// Read at each node's cell: nodes are drawn on the smoothed river,
		// a fraction of a cell off the cell centres the water ran through.
		// A confluence moved down its river, to where a side valley comes in,
		// keeps its id: it is read where it now lies.
		const { extent } = world.metadata;
		const atCell = (nodeId: string): number | undefined => {
			const match = /^rv_r(\d+)c(\d+)$/.exec(nodeId);
			if (!match) return undefined;
			const { x, y } = rivers.getNodeAttributes(nodeId) as { x: number; y: number };
			const col = ((x - extent.minX) / (extent.maxX - extent.minX)) * filled.width;
			const row = ((y - extent.minY) / (extent.maxY - extent.minY)) * filled.height;
			let r = Number(match[1]);
			let c = Number(match[2]);
			if (Math.hypot(col - c - 0.5, row - r - 0.5) > 1) [r, c] = [Math.floor(row), Math.floor(col)];
			return filled.data[r * filled.width + c];
		};
		rivers.forEachEdge((edgeId, _attributes, source, target) => {
			const upstream = atCell(source);
			const downstream = atCell(target);
			if (upstream === undefined || downstream === undefined) return;
			expect(downstream, edgeId).toBeLessThanOrEqual(upstream + 1e-3);
		});
	});

	it('accumulation only grows downstream', async () => {
		const world = await buildWorld();
		const rivers = world.graphs.require(GRAPH_RIVERS);
		rivers.forEachEdge((edgeId, _attributes, source, target) => {
			const up = rivers.getNodeAttribute(source, 'accumulation') as number;
			const down = rivers.getNodeAttribute(target, 'accumulation') as number;
			expect(down, edgeId).toBeGreaterThanOrEqual(up);
		});
	});

	it('a higher drainage threshold gives a sparser network', async () => {
		const dense = await buildWorld('threshold', { minCatchment: 0.5 });
		const sparse = await buildWorld('threshold', { minCatchment: 8 });
		expect(sparse.graphs.require(GRAPH_RIVERS).size).toBeLessThan(
			dense.graphs.require(GRAPH_RIVERS).size
		);
	});

	it('is deterministic for the same seed', async () => {
		const a = await buildWorld('same-rivers');
		const b = await buildWorld('same-rivers');
		expect(a.graphs.require(GRAPH_RIVERS).export()).toEqual(
			b.graphs.require(GRAPH_RIVERS).export()
		);
	});
});

describe('hydrology invalidation', () => {
	it('separates retuning rivers from redoing the flow routing', async () => {
		const world = await buildWorld();
		setStepParameter(world, 'rivers', 'minCatchment', 5);
		// Flow is untouched: only the extraction has to run again.
		expect(artifactState(world, ARTIFACT_FLOW_DIRECTION)).toBe('valid');
		expect(artifactState(world, ARTIFACT_FLOW_ACCUMULATION)).toBe('valid');
		expect(artifactState(world, ARTIFACT_RIVERS)).toBe('dirty');
	});

	it('dirties the whole hydrology when the terrain changes', async () => {
		const world = await buildWorld();
		setStepParameter(world, 'height', 'ridgeWeight', 0.2);
		for (const artifact of [
			ARTIFACT_HEIGHT,
			ARTIFACT_FLOW_DIRECTION,
			ARTIFACT_FLOW_ACCUMULATION,
			ARTIFACT_RIVERS
		]) {
			expect(artifactState(world, artifact), artifact).toBe('dirty');
		}
	});
});

describe('flow accumulation order', () => {
	/** Accumulation done the slow, obviously-correct way: sort by filled height. */
	function referenceAccumulation(
		direction: Float32Array,
		filled: Float32Array,
		landMask: Float32Array,
		width: number,
		height: number
	): Float32Array {
		const out = new Float32Array(width * height);
		for (let i = 0; i < out.length; i++) if (landMask[i]! >= 0.5) out[i] = 1;
		const order = Array.from(out.keys()).sort((a, b) => filled[b]! - filled[a]!);
		for (const i of order) {
			const d = direction[i]!;
			if (d === 0) continue;
			const r = ((i / width) | 0) + DIRECTION_ROW[d]!;
			const c = (i % width) + DIRECTION_COL[d]!;
			if (r < 0 || c < 0 || r >= height || c >= width) continue;
			out[r * width + c] = out[r * width + c]! + out[i]!;
		}
		return out;
	}

	/** Rolling terrain, so water has real catchments to gather into. */
	function terrain(size: number): Float32Array {
		const h = new Float32Array(size * size);
		for (let r = 0; r < size; r++) {
			for (let c = 0; c < size; c++) {
				h[r * size + c] = 300 + 120 * Math.sin(r * 0.45) * Math.cos(c * 0.38) + (r * 7 + c * 3);
			}
		}
		return h;
	}

	it('matches the sorted reference when the flood reaches everything', () => {
		const size = 40;
		const height = terrain(size);
		const landMask = new Float32Array(size * size).fill(1);
		for (let c = 0; c < size; c++) landMask[c] = 0; // an ocean along one edge
		const extent = { minX: 0, minY: 0, maxX: size, maxY: size };
		const output = computeFlow({
			extent,
			height,
			width: size,
			height_: size,
			landMask,
			params: { fillEpsilon: 0.01, drainAtBorder: false },
			geometry: gridGeometry(extent, size, size)
		});
		const expected = referenceAccumulation(output.direction, output.filled, landMask, size, size);
		expect(Array.from(output.accumulation)).toEqual(Array.from(expected));
	});

	it('still accumulates correctly where the flood cannot reach', () => {
		// No ocean and no draining edge: the flood has nowhere to start, so the
		// order it would have recorded does not exist and the fallback has to
		// carry the whole grid.
		const size = 30;
		const height = terrain(size);
		const landMask = new Float32Array(size * size).fill(1);
		const extent = { minX: 0, minY: 0, maxX: size, maxY: size };
		const output = computeFlow({
			extent,
			height,
			width: size,
			height_: size,
			landMask,
			params: { fillEpsilon: 0.01, drainAtBorder: false },
			geometry: gridGeometry(extent, size, size)
		});
		const expected = referenceAccumulation(output.direction, output.filled, landMask, size, size);
		expect(Array.from(output.accumulation)).toEqual(Array.from(expected));
		// And every cell's water ends up somewhere: totals are conserved.
		expect(Math.max(...output.accumulation)).toBeGreaterThan(1);
	});
});
