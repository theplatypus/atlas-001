/**
 * Calibration of the relief skeleton against the mountain lab.
 *
 * Renders side by side, with the lab's own shading: the lab's default range,
 * the same range before its erosion passes, and a crop of a generated world
 * the lab's size (LAB_KM across), its relief stretched to the lab's. Prints
 * the same measures for each: relief, slope, flat ground and the spacing
 * between valleys, the world's averaged over several crops.
 *
 *   npx vite-node --config scripts/vite.bench.config.ts scripts/calibrate-relief.ts \
 *     [out.png] [seed] [preset] [lon lat]
 *
 * CAL_PARAMS='{"strikeAlignment":0.3}' overrides skeleton parameters, and
 * OVERLAY=1 also saves the stored valleys and ridges drawn over the world.
 *
 * Crops are centred on stored valley anchors draining about as much as the
 * lab's trunk, the highest first, unless a centre is given. Their
 * elevation is the skeleton's elevation function E, at full resolution:
 * what the map draws at close zoom once the detail blends it in, before
 * level-of-detail tributaries and finishing erosion.
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { runStale } from '../src/lib/world/pipeline/pipeline.js';
import { GRAPH_SKELETON_RIDGES, GRAPH_SKELETON_VALLEYS } from '../src/lib/world/model/types.js';
import { skeletonInput } from '../src/lib/world/generation/steps/skeleton.js';
import { skeletonCurves } from '../src/lib/world/skeleton/curves.js';
import { sampleGrid } from '../src/lib/world/skeleton/domain.js';
import { LAB_KM, prepareSkeleton, skeletonElevation } from '../src/lib/world/skeleton/evaluate.js';
import { skeletonTerrain } from '../src/lib/world/skeleton/generate.js';
import {
	generateLabStages,
	labDefaultCurves,
	LAB_N,
	shadeLab
} from '../src/lib/world/skeleton/lab/mountainLab.js';

const out = process.argv[2] ?? 'docs/relief-skeleton/calibration.png';
const seed = process.argv[3] ?? 'bench-1';
const preset = process.argv[4] ?? 'region';
const N = LAB_N;
const KM_PER_DEGREE = 111.32;
/** The lab's trunk drains about this much, km². */
const TRUNK_AREA = [1000, 4000];
/** Crops measured; the first is drawn. */
const CROPS = 8;
const LAB_SEED = 4317;
/**
 * Valley spacing is measured twice on ground smoothed over some km, counting
 * valleys at least some share of the relief deep: main valleys, and every
 * valley the skeleton draws. Gullies finer than the skeleton are smoothed away.
 */
const MAIN = { smoothKm: 3, prominence: 0.25 };
const ALL = { smoothKm: 1, prominence: 0.05 };

// The lab, in metres: its heights are in units of the square's side.
const labStages = generateLabStages(LAB_SEED, labDefaultCurves());
const labHeights = labStages.eroded.map((h) => h * LAB_KM * 1000);
// Before its erosion passes: the skeleton's share of the lab. The passes
// are the world's finishing erosion, at close zoom.
const labCarved = labStages.carved.map((h) => h * LAB_KM * 1000);

// The world.
const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
const world = createWorld({ seed, extent });
for (const [key, value] of Object.entries(JSON.parse(process.env.CAL_PARAMS ?? '{}'))) {
	setStepParameter(world, 'skeleton', key, value);
}
await runStale(world);
const valleys = world.graphs.require(GRAPH_SKELETON_VALLEYS);
const ridges = world.graphs.require(GRAPH_SKELETON_RIDGES);
const params = world.pipeline.stepParams.skeleton as { variation: number };
const prepared = prepareSkeleton(skeletonCurves(valleys, ridges), {
	extent,
	seed,
	variation: params.variation
});
// The targets the ranges rise to and the uplands below them, as the height
// stage computes them.
const input = skeletonInput(
	world,
	world.pipeline.stepParams.skeleton as never,
	`${seed}::skeleton`
);
if (!input) throw new Error('this world has no mountains');
const terrain = skeletonTerrain(input);
const grid = (data: Float32Array | undefined, x: number, y: number) =>
	data ? sampleGrid(data, terrain.width, terrain.height, extent, false, x, y) : 0;
const sample = { value: 0, mountain: 0 };
const elevation = (x: number, y: number): number => {
	terrain.terrain.land(
		x,
		y,
		Math.max(0, grid(terrain.coast, x, y)),
		grid(terrain.tectonics, x, y),
		grid(terrain.hotspot, x, y),
		grid(terrain.suture, x, y),
		sample
	);
	const target = Math.min(sample.value, terrain.terrain.params.maxElevation);
	const base = Math.max(0, Math.min(target, sample.value - sample.mountain));
	return skeletonElevation(prepared, x, y, target, base);
};
// Crops: centred on the highest stored anchors draining about as much as
// the lab's trunk, at least a crop apart; the first is drawn.
const centres: [number, number][] = [];
if (Number.isFinite(Number(process.argv[5])) && Number.isFinite(Number(process.argv[6]))) {
	centres.push([Number(process.argv[5]), Number(process.argv[6])]);
} else {
	const candidates: { x: number; y: number; z: number }[] = [];
	valleys.forEachNode((_id, a) => {
		if (a.area >= TRUNK_AREA[0]! && a.area <= TRUNK_AREA[1]!) candidates.push(a);
	});
	candidates.sort((a, b) => b.z - a.z);
	for (const a of candidates) {
		if (centres.length === CROPS) break;
		const apart = centres.every(([x, y]) => {
			const kx = KM_PER_DEGREE * Math.cos((y * Math.PI) / 180);
			return Math.hypot((a.x - x) * kx, (a.y - y) * KM_PER_DEGREE) >= LAB_KM;
		});
		if (apart) centres.push([a.x, a.y]);
	}
}
const crop = ([cx, cy]: [number, number]): Float64Array => {
	const kx = KM_PER_DEGREE * Math.cos((cy * Math.PI) / 180);
	const h = new Float64Array(N * N);
	for (let r = 0; r < N; r++) {
		for (let c = 0; c < N; c++) {
			const x = cx + ((c / (N - 1) - 0.5) * LAB_KM) / kx;
			const y = cy + ((0.5 - r / (N - 1)) * LAB_KM) / KM_PER_DEGREE;
			h[r * N + c] = elevation(x, y);
		}
	}
	return h;
};
const [cx, cy] = centres[0]!;
const kx = KM_PER_DEGREE * Math.cos((cy * Math.PI) / 180);

// Measures.
interface Measures {
	p5: number;
	p50: number;
	p95: number;
	slope: number;
	steep: number;
	flat: number;
	plateau: number;
	mainSpacing: number;
	spacing: number;
}

function measure(h: Float64Array): Measures {
	const cell = (LAB_KM * 1000) / (N - 1);
	const sorted = Float64Array.from(h).sort();
	const q = (p: number) => sorted[Math.floor(p * (sorted.length - 1))]!;
	let slopeSum = 0;
	let steep = 0;
	let flat = 0;
	let plateau = 0;
	let inner = 0;
	for (let r = 1; r < N - 1; r++) {
		for (let c = 1; c < N - 1; c++) {
			const i = r * N + c;
			const dx = (h[i + 1]! - h[i - 1]!) / (2 * cell);
			const dy = (h[i + N]! - h[i - N]!) / (2 * cell);
			const deg = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
			slopeSum += deg;
			if (deg > 30) steep++;
			if (deg < 5) flat++;
			if (deg < 15 && h[i]! > q(0.5)) plateau++;
			inner++;
		}
	}
	// Valleys crossed by rows and columns: minima below the highest ground
	// on each side, before a lower point, by a share of the relief.
	const spacing = ({ smoothKm, prominence }: { smoothKm: number; prominence: number }) => {
		const smooth = boxBlur(h, Math.round((smoothKm / LAB_KM) * (N - 1)));
		let minima = 0;
		const line = new Float64Array(N);
		for (let k = 0; k < 2 * N; k++) {
			for (let t = 0; t < N; t++) line[t] = k < N ? smooth[k * N + t]! : smooth[t * N + (k - N)]!;
			minima += prominentMinima(line, prominence * (q(0.95) - q(0.05)));
		}
		return (2 * N * LAB_KM) / Math.max(1, minima);
	};
	return {
		p5: q(0.05),
		p50: q(0.5),
		p95: q(0.95),
		slope: slopeSum / inner,
		steep: steep / inner,
		flat: flat / inner,
		plateau: plateau / inner,
		mainSpacing: spacing(MAIN),
		spacing: spacing(ALL)
	};
}

/** A separable box blur of radius `r` cells, clamped at the edges. */
function boxBlur(h: Float64Array, r: number): Float64Array {
	const pass = (src: Float64Array, horizontal: boolean) => {
		const dst = new Float64Array(src.length);
		for (let a = 0; a < N; a++) {
			for (let b = 0; b < N; b++) {
				let sum = 0;
				for (let d = -r; d <= r; d++) {
					const t = Math.min(N - 1, Math.max(0, b + d));
					sum += horizontal ? src[a * N + t]! : src[t * N + a]!;
				}
				dst[horizontal ? a * N + b : b * N + a] = sum / (2 * r + 1);
			}
		}
		return dst;
	};
	return pass(pass(h, true), false);
}

/** Local minima with ground at least `prominence` higher on both sides before any lower point. */
function prominentMinima(line: Float64Array, prominence: number): number {
	let count = 0;
	for (let t = 1; t < line.length - 1; t++) {
		const v = line[t]!;
		if (!(v < line[t - 1]! && v <= line[t + 1]!)) continue;
		const side = (step: number) => {
			let top = v;
			for (let s = t + step; s >= 0 && s < line.length; s += step) {
				if (line[s]! < v) break;
				top = Math.max(top, line[s]!);
			}
			return top - v;
		};
		if (side(-1) >= prominence && side(1) >= prominence) count++;
	}
	return count;
}

// The lab is drawn with its heights in units of the square's side, which
// makes it far steeper than real mountains. The world is drawn and measured
// with its relief stretched to the lab's, and the stretch reported.
const relief = (h: Float64Array) => {
	const sorted = Float64Array.from(h).sort();
	return sorted[Math.floor(0.95 * (N * N - 1))]! - sorted[Math.floor(0.05 * (N * N - 1))]!;
};
const stretch = (h: Float64Array) => {
	const exaggeration = relief(labHeights) / relief(h);
	return { exaggeration, stretched: h.map((v) => v * exaggeration) };
};
const lab = measure(labHeights);
const carved = measure(labCarved);
const crops = centres.map((centre) => {
	const h = crop(centre);
	const { exaggeration, stretched } = stretch(h);
	return { relief: relief(h), exaggeration, stretched, measures: measure(stretched) };
});
const mean = (f: (c: (typeof crops)[number]) => number) =>
	crops.reduce((sum, c) => sum + f(c), 0) / crops.length;
const ours: Measures = {
	p5: 0,
	p50: 0,
	p95: 0,
	slope: mean((c) => c.measures.slope),
	steep: mean((c) => c.measures.steep),
	flat: mean((c) => c.measures.flat),
	plateau: mean((c) => c.measures.plateau),
	mainSpacing: mean((c) => c.measures.mainSpacing),
	spacing: mean((c) => c.measures.spacing)
};
const row = (name: string, f: (m: Measures) => string) =>
	console.log(`| ${name} | ${f(lab)} | ${f(carved)} | ${f(ours)} |`);
console.log(
	`world ${seed} ${preset}, ${crops.length} crops, drawn at ${cx.toFixed(3)}, ${cy.toFixed(3)}`
);
console.log('| Measure | Lab | Lab before erosion | World |');
console.log('| --- | ---: | ---: | ---: |');
console.log(
	`| Relief, 5th to 95th percentile (m) | ${(lab.p95 - lab.p5).toFixed(0)} | ${(carved.p95 - carved.p5).toFixed(0)} | ${mean((c) => c.relief).toFixed(0)} |`
);
console.log(`| Vertical stretch | 1 | 1 | ${mean((c) => c.exaggeration).toFixed(2)} |`);
row('Mean slope as drawn (°)', (m) => m.slope.toFixed(1));
row('Steeper than 30° as drawn', (m) => `${(100 * m.steep).toFixed(0)} %`);
row('Flatter than 5° as drawn', (m) => `${(100 * m.flat).toFixed(0)} %`);
row('High ground flatter than 15° as drawn', (m) => `${(100 * m.plateau).toFixed(0)} %`);
row('Main valley spacing (km)', (m) => m.mainSpacing.toFixed(1));
row('Valley spacing (km)', (m) => m.spacing.toFixed(1));
const stretched = crops[0]!.stretched;

// The image: the lab, the lab before erosion, the world.
const GAP = 12;
const width = 3 * N + 2 * GAP;
const rgb = new Uint8Array(width * N * 3).fill(255);
const paste = (shade: Uint8ClampedArray, left: number) => {
	for (let i = 0; i < N * N; i++) {
		const o = (Math.floor(i / N) * width + left + (i % N)) * 3;
		rgb[o] = shade[4 * i]!;
		rgb[o + 1] = shade[4 * i + 1]!;
		rgb[o + 2] = shade[4 * i + 2]!;
	}
};
// shadeLab expects heights in units of the square's side.
const toLab = (h: Float64Array) => h.map((v) => v / (LAB_KM * 1000));
paste(shadeLab(toLab(labHeights)), 0);
paste(shadeLab(toLab(labCarved)), N + GAP);
paste(shadeLab(toLab(stretched)), 2 * (N + GAP));
writeFileSync(out, encodePng(width, N, rgb));
if (process.env.OVERLAY) {
	// The stored skeleton over the world: valleys blue, ridges red.
	const overlay = rgb.slice();
	const draw = (x0: number, y0: number, x1: number, y1: number, color: number[]) => {
		const px = (x: number) => (((x - cx) * kx) / LAB_KM + 0.5) * (N - 1);
		const py = (y: number) => (0.5 - ((y - cy) * KM_PER_DEGREE) / LAB_KM) * (N - 1);
		const steps = Math.ceil(Math.hypot(px(x1) - px(x0), py(y1) - py(y0))) + 1;
		for (let s = 0; s <= steps; s++) {
			const c = Math.round(px(x0) + ((px(x1) - px(x0)) * s) / steps);
			const r = Math.round(py(y0) + ((py(y1) - py(y0)) * s) / steps);
			if (c < 0 || c >= N || r < 0 || r >= N) continue;
			const o = (r * width + 2 * (N + GAP) + c) * 3;
			overlay.set(color, o);
		}
	};
	valleys.forEachEdge((_e, _a, _s, _t, a, b) => draw(a.x, a.y, b.x, b.y, [40, 90, 230]));
	ridges.forEachEdge((_e, _a, _s, _t, a, b) => draw(a.x, a.y, b.x, b.y, [220, 40, 40]));
	writeFileSync(out.replace(/\.png$/, '-overlay.png'), encodePng(width, N, overlay));
}
console.log(`saved ${out}`);

function encodePng(w: number, h: number, data: Uint8Array): Buffer {
	const raw = Buffer.alloc((w * 3 + 1) * h);
	for (let y = 0; y < h; y++) {
		Buffer.from(data.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
	}
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(w, 0);
	ihdr.writeUInt32BE(h, 4);
	ihdr[8] = 8;
	ihdr[9] = 2;
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', ihdr),
		chunk('IDAT', deflateSync(raw)),
		chunk('IEND', Buffer.alloc(0))
	]);
}

function chunk(type: string, body: Buffer): Buffer {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(body.length);
	const typed = Buffer.concat([Buffer.from(type), body]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(typed));
	return Buffer.concat([length, typed, crc]);
}

function crc32(bytes: Buffer): number {
	let c = ~0;
	for (const byte of bytes) {
		c ^= byte;
		for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
	}
	return ~c >>> 0;
}
