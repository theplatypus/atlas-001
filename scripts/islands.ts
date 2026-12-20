/**
 * Island comparison renders, for tuning coastal islands and arc volcanoes.
 *
 *   npx vite-node --config scripts/vite.bench.config.ts scripts/islands.ts [outDir] [preset]
 *
 * For each bench seed, generates the world (a continent by default) as far
 * as the height stage at height resolutions 256 and 512 and saves into
 * `outDir` (default docs/islands):
 *
 *   <seed>-map.png    the whole world at 512
 *   <seed>-crops.png  three crops, 256 on the left and 512 on the right:
 *                     the coast with the most coastal islands, a long calm
 *                     coast with few, and the stretch with the most arc
 *                     islands
 *
 * Land of the land mask is grey to white by elevation, the sea blue by
 * depth, and islands coloured by origin: hotspot red, arc orange, coastal
 * green. It prints the island cells of each origin.
 *
 * SEEDS=a,b picks the seeds; HEIGHT='{"coastalIslands":1}' overrides height
 * parameters.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { artifactState, orderedSteps, runStep } from '../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	ISLAND_ARC,
	ISLAND_COASTAL,
	ISLAND_HOTSPOT
} from '../src/lib/world/model/types.js';
import type { World } from '../src/lib/world/model/types.js';
import { resampleNearest } from '../src/lib/world/generation/resample.js';

const outDir = resolve(process.argv[2] ?? 'docs/islands');
const preset = process.argv[3] ?? 'continent';
const seeds = (process.env.SEEDS ?? 'bench-1,bench-2,bench-3').split(',');
const overrides = JSON.parse(process.env.HEIGHT ?? '{}') as Record<string, unknown>;
const RESOLUTIONS = [256, 512] as const;
/** Crop side, as a share of the world's width. */
const CROP = 0.16;
/** Each crop is drawn this many pixels across. */
const CROP_PIXELS = 384;
const GAP = 8;

interface Rendered {
	width: number;
	height: number;
	elevation: Float32Array;
	islands: Float32Array;
	mask: Float32Array;
}

mkdirSync(outDir, { recursive: true });
for (const seed of seeds) {
	const runs = new Map<number, Rendered>();
	for (const resolution of RESOLUTIONS) {
		const world = createWorld({ seed, extent: WORLD_PRESETS.find((p) => p.id === preset)!.extent });
		setStepParameter(world, 'height', 'resolution', resolution);
		for (const [key, value] of Object.entries(overrides)) {
			setStepParameter(world, 'height', key, value as never);
		}
		await upToHeight(world);
		const height = world.fields.require(FIELD_HEIGHT);
		const islands = world.fields.require(FIELD_ISLANDS);
		const mask = world.fields.require(FIELD_LAND_MASK);
		runs.set(resolution, {
			width: height.width,
			height: height.height,
			elevation: height.data as Float32Array,
			islands: islands.data as Float32Array,
			mask: resampleNearest(
				mask.data as Float32Array,
				mask.width,
				mask.height,
				height.width,
				height.height
			)
		});
		const counts = [0, 0, 0, 0];
		for (const v of islands.data) counts[Math.round(v)]! += 1;
		console.log(
			`${seed} ${preset} ${height.width}x${height.height}: hotspot ${counts[ISLAND_HOTSPOT]}, arc ${counts[ISLAND_ARC]}, coastal ${counts[ISLAND_COASTAL]} island cells`
		);
	}
	const fine = runs.get(512)!;
	const map = paint(fine, 0, 0, 1, 1, fine.width, fine.height);
	writeFileSync(resolve(outDir, `${seed}-map.png`), encodePng(fine.width, fine.height, map));

	// Crops, chosen on the finer grid, in shares of the world.
	const side = CROP;
	const sideY = (side * fine.width) / fine.height;
	const windows = [
		best(fine, side, sideY, (w) => w.coastal),
		best(fine, side, sideY, (w) => w.coast - 40 * w.coastal - 40 * w.volcanic),
		best(fine, side, sideY, (w) => w.arc)
	];
	const sheetWidth = 2 * CROP_PIXELS + GAP;
	const sheetHeight = windows.length * CROP_PIXELS + (windows.length - 1) * GAP;
	const sheet = new Uint8Array(sheetWidth * sheetHeight * 3).fill(255);
	windows.forEach(([u, v], row) => {
		RESOLUTIONS.forEach((resolution, column) => {
			const tile = paint(runs.get(resolution)!, u, v, side, sideY, CROP_PIXELS, CROP_PIXELS);
			blit(
				sheet,
				sheetWidth,
				tile,
				CROP_PIXELS,
				column * (CROP_PIXELS + GAP),
				row * (CROP_PIXELS + GAP)
			);
		});
	});
	writeFileSync(resolve(outDir, `${seed}-crops.png`), encodePng(sheetWidth, sheetHeight, sheet));
	console.log(`saved ${seed}-map.png and ${seed}-crops.png in ${outDir}`);
}

async function upToHeight(world: World): Promise<void> {
	for (const step of orderedSteps()) {
		if (step.outputs.some((o) => artifactState(world, o) !== 'valid')) {
			await runStep(world, step.id);
		}
		if (step.id === 'height') break;
	}
}

interface WindowCounts {
	coast: number;
	coastal: number;
	arc: number;
	volcanic: number;
}

/** The window, as its corner in shares of the world, that scores highest. */
function best(
	run: Rendered,
	side: number,
	sideY: number,
	score: (w: WindowCounts) => number
): [number, number] {
	const { width, height, islands, mask } = run;
	const cw = Math.round(side * width);
	const ch = Math.round(sideY * height);
	let top: [number, number] = [0, 0];
	let topScore = -Infinity;
	const step = Math.max(1, Math.round(cw / 4));
	for (let r0 = 0; r0 + ch <= height; r0 += step) {
		for (let c0 = 0; c0 + cw <= width; c0 += step) {
			const w: WindowCounts = { coast: 0, coastal: 0, arc: 0, volcanic: 0 };
			for (let r = r0; r < r0 + ch; r++) {
				for (let c = c0; c < c0 + cw; c++) {
					const i = r * width + c;
					const origin = Math.round(islands[i]!);
					if (origin === ISLAND_COASTAL) w.coastal += 1;
					if (origin === ISLAND_ARC) w.arc += 1;
					if (origin === ISLAND_HOTSPOT) w.volcanic += 1;
					if (c + 1 < width && mask[i]! >= 0.5 !== mask[i + 1]! >= 0.5) w.coast += 1;
				}
			}
			const s = score(w);
			if (s > topScore) {
				topScore = s;
				top = [c0 / width, r0 / height];
			}
		}
	}
	return top;
}

/** The window [u, u + du] x [v, v + dv], in shares of the world, as `pw` x `ph` pixels. */
function paint(
	run: Rendered,
	u: number,
	v: number,
	du: number,
	dv: number,
	pw: number,
	ph: number
): Uint8Array {
	const { width, height, elevation, islands, mask } = run;
	const out = new Uint8Array(pw * ph * 3);
	for (let py = 0; py < ph; py++) {
		// North up: rows run south to north.
		const r = Math.min(height - 1, Math.floor((v + dv * (1 - (py + 0.5) / ph)) * height));
		for (let px = 0; px < pw; px++) {
			const c = Math.min(width - 1, Math.floor((u + (du * (px + 0.5)) / pw) * width));
			const i = r * width + c;
			const e = elevation[i]!;
			const origin = Math.round(islands[i]!);
			let rgb: [number, number, number];
			if (origin === ISLAND_HOTSPOT) rgb = [215, 50, 40];
			else if (origin === ISLAND_ARC) rgb = [240, 150, 20];
			else if (origin === ISLAND_COASTAL) rgb = [40, 160, 60];
			else if (mask[i]! >= 0.5 || e > 0) {
				const t = Math.min(1, Math.max(0, e / 3000));
				const g = Math.round(150 + 105 * t);
				rgb = [g, g - 10, g - 25];
			} else {
				const t = Math.min(1, Math.max(0, -e / 4000));
				rgb = [Math.round(150 - 120 * t), Math.round(200 - 130 * t), Math.round(235 - 90 * t)];
			}
			out.set(rgb, (py * pw + px) * 3);
		}
	}
	return out;
}

function blit(
	sheet: Uint8Array,
	sheetWidth: number,
	tile: Uint8Array,
	side: number,
	x: number,
	y: number
): void {
	for (let r = 0; r < side; r++) {
		sheet.set(tile.subarray(r * side * 3, (r + 1) * side * 3), ((y + r) * sheetWidth + x) * 3);
	}
}

function encodePng(w: number, h: number, data: Uint8Array): Buffer {
	const raw = Buffer.alloc((w * 3 + 1) * h);
	for (let y = 0; y < h; y++) {
		Buffer.from(data.buffer, data.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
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
