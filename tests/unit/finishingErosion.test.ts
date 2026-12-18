import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { createWorldDetail, snapshotForDetail } from '../../src/lib/world/detail/index.js';
import type { WorldDetail } from '../../src/lib/world/detail/index.js';
import { sampleBicubic } from '../../src/lib/world/detail/bicubic.js';
import { finishingSource, prepareSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import {
	EROSION_BLOCK,
	EROSION_CELL_KM,
	EROSION_CORE,
	EROSION_MARGIN,
	finishingErosion,
	finishingPasses
} from '../../src/lib/world/skeleton/finishing.js';
import { FIELD_HEIGHT } from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';

const KM = 111.32;
const CELL_LAT = EROSION_CELL_KM / KM;

let world: World;
let detail: WorldDetail;
let prepared: PreparedSkeleton;
/** The highest stored cell's centre: the heart of the highest range. */
let summit: { x: number; y: number };

/** A world's skeleton, prepared as detail prepares it. */
function preparedOf(w: World): PreparedSkeleton {
	const skeleton = snapshotForDetail(w).skeleton!;
	return prepareSkeleton(skeleton.curves, {
		extent: w.metadata.extent,
		seed: skeleton.seed,
		variation: skeleton.variation,
		terrain: (x, y, out) => {
			const target = sampleBicubic(skeleton.target, x, y);
			out[0] = target;
			out[1] = Math.max(0, Math.min(target, sampleBicubic(skeleton.base, x, y)));
		}
	});
}

/** A block row's longitude step, as the lattice lays it out off a globe. */
const rowStep = (row: number) =>
	CELL_LAT / Math.cos(((row + 0.5) * EROSION_CORE * CELL_LAT * Math.PI) / 180);

beforeAll(async () => {
	world = createWorld({ seed: 'zoom-detail' });
	await runStale(world);
	detail = createWorldDetail(snapshotForDetail(world));
	prepared = preparedOf(world);
	const f = world.fields.get(FIELD_HEIGHT)!;
	let best = -Infinity;
	summit = { x: 0, y: 0 };
	for (let r = 0; r < f.height; r++) {
		for (let c = 0; c < f.width; c++) {
			const v = f.data[r * f.width + c]!;
			if (v <= best) continue;
			best = v;
			summit = {
				x: f.extent.minX + ((c + 0.5) * (f.extent.maxX - f.extent.minX)) / f.width,
				y: f.extent.minY + ((r + 0.5) * (f.extent.maxY - f.extent.minY)) / f.height
			};
		}
	}
}, 60_000);

describe('finishing erosion', () => {
	it('shows from where a pixel covers a cell of its lattice', () => {
		const f = world.fields.get(FIELD_HEIGHT)!;
		const cellKm = ((f.extent.maxY - f.extent.minY) / f.height) * KM;
		// A stored cell spans 8 pixels at level 1, twice as many each level on.
		const pixelKm = (level: number) => cellKm / (8 * 2 ** (level - 1));
		expect(pixelKm(detail.erosionLevel)).toBeLessThanOrEqual(EROSION_CELL_KM * 1.05);
		expect(pixelKm(detail.erosionLevel - 1)).toBeGreaterThan(EROSION_CELL_KM);
	});

	it('only lowers the ground, and wears the slopes', () => {
		let worn = 0;
		let count = 0;
		for (let k = 0; k < 2000; k++) {
			const x = summit.x + (((k * 0.6180339) % 1) - 0.5) * 0.3;
			const y = summit.y + (((k * 0.4142135) % 1) - 0.5) * 0.3;
			const e = finishingErosion(prepared, x, y);
			expect(e).toBeLessThanOrEqual(0);
			if (e < -10) worn++;
			count++;
		}
		expect(worn / count).toBeGreaterThan(0.3);
	});

	it('meets itself between blocks without seams', () => {
		// Lines 15 km long, every 30 m: across a boundary between blocks, and
		// parallel to them through the middle of a block, where no other
		// block reaches.
		const steps = 500;
		const spacing = 0.03;
		const largestStep = (line: (s: number) => [number, number]) => {
			let most = 0;
			let prev = finishingErosion(prepared, ...line(0));
			for (let s = 1; s <= steps; s++) {
				const e = finishingErosion(prepared, ...line(s));
				most = Math.max(most, Math.abs(e - prev));
				prev = e;
			}
			return most;
		};
		const row = Math.floor(summit.y / CELL_LAT / EROSION_CORE);
		const step = rowStep(row);
		const column = Math.floor((summit.x - world.metadata.extent.minX) / step / EROSION_CORE);
		const length = (steps * spacing) / KM;
		// Across the boundary between this row of blocks and the next, north
		// to south, at ten longitudes through the block's core.
		const boundary = (row + 1) * EROSION_CORE * CELL_LAT;
		const middle = (row + 0.5) * EROSION_CORE * CELL_LAT;
		const coreX = (i: number) =>
			world.metadata.extent.minX + (column * EROSION_CORE + 40 + i * 11) * step;
		let across = 0;
		let within = 0;
		for (let i = 0; i < 10; i++) {
			const x = coreX(i);
			across = Math.max(
				across,
				largestStep((s) => [x, boundary - length / 2 + (s * spacing) / KM])
			);
			within = Math.max(
				within,
				largestStep((s) => [x, middle - length / 2 + (s * spacing) / KM])
			);
		}
		// And across the boundary between this column and the next, west to east.
		const east = world.metadata.extent.minX + (column + 1) * EROSION_CORE * step;
		const centre = world.metadata.extent.minX + (column + 0.5) * EROSION_CORE * step;
		const coreY = (i: number) => (row * EROSION_CORE + 40 + i * 11) * CELL_LAT;
		const kx = KM * Math.cos((middle * Math.PI) / 180);
		let acrossX = 0;
		let withinX = 0;
		for (let i = 0; i < 10; i++) {
			const y = coreY(i);
			acrossX = Math.max(
				acrossX,
				largestStep((s) => [east - (steps * spacing) / kx / 2 + (s * spacing) / kx, y])
			);
			withinX = Math.max(
				withinX,
				largestStep((s) => [centre - (steps * spacing) / kx / 2 + (s * spacing) / kx, y])
			);
		}
		console.log(
			`largest steps: ${across.toFixed(1)} m across rows, ${within.toFixed(1)} m within; ` +
				`${acrossX.toFixed(1)} m across columns, ${withinX.toFixed(1)} m within`
		);
		expect(within).toBeGreaterThan(1);
		expect(across).toBeLessThanOrEqual(1.5 * within);
		expect(withinX).toBeGreaterThan(1);
		expect(acrossX).toBeLessThanOrEqual(1.5 * withinX);
	});

	it('leaves valley floors as they are', () => {
		const snap = snapshotForDetail(world);
		const unworn = createWorldDetail({
			...snap,
			skeleton: { ...snap.skeleton!, finishingErosion: false }
		});
		const level = detail.erosionLevel + 1;
		const lines = prepared.valleys;
		let floors = 0;
		let walls = 0;
		let wornWalls = 0;
		for (let j = 0; j < lines.x.length; j++) {
			const x = lines.x[j]!;
			const y = lines.y[j]!;
			if (Math.hypot((x - summit.x) * 97, (y - summit.y) * KM) > 150) continue;
			// Floors wide enough that the sixteen lattice cells the wear is read
			// from, at most 424 m from the curve, lie on them however rough their
			// edge (0.78 of the floor at least).
			if (0.78 * lines.floor![j]! < 0.45) continue;
			expect(finishingErosion(prepared, x, y)).toBe(0);
			// And detail shows the floor as it is without erosion.
			expect(detail.elevation(x, y, level)).toBe(unworn.elevation(x, y, level));
			floors++;
			// Half way up the walls, erosion wears the ground.
			const across = lines.floor![j]! + 0.5 * lines.wall![j]!;
			const e = finishingErosion(prepared, x + across / 97, y);
			walls++;
			if (e < 0) wornWalls++;
		}
		expect(floors).toBeGreaterThan(30);
		expect(wornWalls / walls).toBeGreaterThan(0.5);
	}, 60_000);

	it('gives detail the same answer on every thread, with erosion', () => {
		const other = createWorldDetail(structuredClone(snapshotForDetail(world)));
		const level = detail.erosionLevel + 2;
		for (let k = 0; k < 300; k++) {
			const x = summit.x + (((k * 0.7548776) % 1) - 0.5) * 0.2;
			const y = summit.y + (((k * 0.5698402) % 1) - 0.5) * 0.2;
			expect(other.elevation(x, y, level)).toBe(detail.elevation(x, y, level));
		}
	});

	it('runs a block’s nine passes in under 100 ms', () => {
		// A block's ground, as finishing erosion reads it, around the summit.
		const row = Math.floor(summit.y / CELL_LAT / EROSION_CORE);
		const step = rowStep(row);
		const count = EROSION_BLOCK * EROSION_BLOCK;
		const h = new Float64Array(count);
		const uplift = new Float64Array(count);
		const fixed = new Uint8Array(count);
		const cell = { elevation: 0, blend: 1, uplift: 0 };
		const land = new Float64Array(2);
		let t0 = performance.now();
		for (let k = 0; k < count; k++) {
			const i = k % EROSION_BLOCK;
			const j = Math.floor(k / EROSION_BLOCK);
			const x = summit.x + (i - EROSION_BLOCK / 2) * step;
			const y = summit.y + (j - EROSION_BLOCK / 2) * CELL_LAT;
			prepared.terrain!(x, y, land);
			finishingSource(prepared, x, y, land[0]!, land[1]!, cell);
			h[k] = cell.elevation;
			uplift[k] = cell.uplift;
			fixed[k] =
				cell.blend === 0 || i === 0 || j === 0 || i === EROSION_BLOCK - 1 || j === EROSION_BLOCK - 1
					? 1
					: 0;
		}
		const sampling = performance.now() - t0;
		// The best of three, as the first run warms the engine up.
		let best = Infinity;
		for (let run = 0; run < 3; run++) {
			const ground = h.slice();
			t0 = performance.now();
			finishingPasses(ground, uplift, fixed, 1234);
			best = Math.min(best, performance.now() - t0);
		}
		console.log(
			`block of ${EROSION_CORE}² + ${EROSION_MARGIN}-cell margins: ` +
				`sampling ${sampling.toFixed(0)} ms, nine passes ${best.toFixed(0)} ms`
		);
		expect(best).toBeLessThan(100);
	});
});
