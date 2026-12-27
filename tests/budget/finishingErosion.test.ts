import { beforeAll, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { snapshotForDetail } from '../../src/lib/world/detail/index.js';
import { sampleBicubic } from '../../src/lib/world/detail/bicubic.js';
import { finishingSource, prepareSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import {
	EROSION_BLOCK,
	EROSION_CELL_KM,
	EROSION_CORE,
	EROSION_MARGIN,
	finishingPasses
} from '../../src/lib/world/skeleton/finishing.js';
import { FIELD_HEIGHT } from '../../src/lib/world/model/types.js';

const KM = 111.32;
const CELL_LAT = EROSION_CELL_KM / KM;

let prepared: PreparedSkeleton;
/** The highest stored cell's centre: the heart of the highest range. */
let summit: { x: number; y: number };

/** A world's skeleton, prepared as detail prepares it. */
function preparedOf(w: ReturnType<typeof createWorld>): PreparedSkeleton {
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
	const world = createWorld({ seed: 'zoom-detail' });
	await runStale(world);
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
	expect(best).toBeLessThan(100 * (Number(process.env.BENCH_FACTOR ?? 1) || 1));
});
