import { cubeSphereGrid } from '../../../src/lib/world/fields/grid.js';
import { climateStep } from '../../../src/lib/world/generation/steps/climate.js';
import type { ClimateParams } from '../../../src/lib/world/generation/climate/types.js';
import { heightStep } from '../../../src/lib/world/generation/steps/height.js';
import type { HeightParams } from '../../../src/lib/world/generation/height/types.js';
import type { WorldExtent } from '../../../src/lib/world/model/types.js';
import { DEFAULT_SKELETON_PARAMS } from '../../../src/lib/world/skeleton/types.js';
import type {
	SkeletonInput,
	SkeletonParams,
	SkeletonValleys
} from '../../../src/lib/world/skeleton/types.js';
import { offsetKm } from '../../../src/lib/world/skeleton/graph.js';
import { createWorld, WORLD_PRESETS } from '../../../src/lib/world/model/world.js';
import { orderedSteps, runStep } from '../../../src/lib/world/pipeline/pipeline.js';
import { skeletonInput } from '../../../src/lib/world/generation/steps/skeleton.js';

export const BELT_EXTENT: WorldExtent = { minX: 0, minY: 30, maxX: 24, maxY: 46 };
/** Latitude of the belt's crest line. */
export const BELT_LATITUDE = 38;

export interface BeltOptions {
	params?: Partial<SkeletonParams>;
	height?: Partial<HeightParams>;
	/** Peak uplift at the belt's core. */
	uplift?: number;
	/** Half-width of the belt, degrees. */
	halfWidth?: number;
	extent?: WorldExtent;
	/** Uplift as a function of position, replacing the straight belt. */
	upliftAt?: (x: number, y: number) => number;
	/** Whether a point is land; everywhere by default. */
	landAt?: (x: number, y: number) => boolean;
	/** Climate parameters over the defaults; without it the relief reads no climate. */
	climate?: Partial<ClimateParams>;
}

/** A world that is all land, with one straight collision belt running east-west. */
export function beltInput(options: BeltOptions = {}): SkeletonInput {
	const extent = options.extent ?? BELT_EXTENT;
	const width = 96;
	const height = Math.round((width * (extent.maxY - extent.minY)) / (extent.maxX - extent.minX));
	const tectonics = new Float32Array(width * height);
	const landMask = new Float32Array(width * height).fill(1);
	const peak = options.uplift ?? 0.6;
	const half = options.halfWidth ?? 1.6;
	for (let row = 0; row < height; row++) {
		const y = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
		for (let col = 0; col < width; col++) {
			const x = extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX);
			tectonics[row * width + col] = options.upliftAt
				? options.upliftAt(x, y)
				: peak * Math.exp(-(((y - BELT_LATITUDE) / half) ** 2));
			if (options.landAt && !options.landAt(x, y)) landMask[row * width + col] = 0;
		}
	}
	return {
		seed: 'belt',
		heightSeed: 'belt::height',
		extent,
		landMask,
		landMaskWidth: width,
		landMaskHeight: height,
		heightParams: {
			...heightStep.defaultParams,
			resolution: 104,
			...options.height
		} as HeightParams,
		params: { ...DEFAULT_SKELETON_PARAMS, pointBudget: 30_000, ...options.params },
		...(options.climate
			? {
					climateSeed: 'belt::climate',
					climateParams: { ...climateStep.defaultParams, ...options.climate }
				}
			: {}),
		tectonics,
		tectonicsWidth: width,
		tectonicsHeight: height
	};
}

/** The meridian a planet's belt runs up, over the pole and down the far side of. */
export const PLANET_BELT_LONGITUDE = 40;
const PLANET_EXTENT: WorldExtent = { minX: -180, minY: -90, maxX: 180, maxY: 90 };

/**
 * A planet on the cube-sphere, all land, with one belt along a great circle:
 * from 20 degrees south up a meridian beside the edge between two faces, over
 * the north pole, and down to 60 degrees on the other side.
 */
export function planetBeltInput(options: BeltOptions = {}): SkeletonInput {
	const resolution = 512;
	const grid = cubeSphereGrid(resolution / 4);
	const tectonics = new Float32Array(grid.cellCount);
	const lambda = (PLANET_BELT_LONGITUDE * Math.PI) / 180;
	const degrees = 180 / Math.PI;
	for (let i = 0; i < tectonics.length; i++) {
		const [x, y, z] = grid.directionOf(i, [0, 0, 0]);
		const beside = Math.asin(y * Math.cos(lambda) - x * Math.sin(lambda)) * degrees;
		const along = Math.atan2(z, x * Math.cos(lambda) + y * Math.sin(lambda)) * degrees;
		if (along < -20 || along > 120) continue;
		tectonics[i] =
			(options.uplift ?? 0.6) * Math.exp(-((beside / (options.halfWidth ?? 1.6)) ** 2));
	}
	const { columns, rows } = grid;
	const input = beltInput({ ...options, extent: PLANET_EXTENT });
	return {
		...input,
		landMask: new Float32Array(grid.cellCount).fill(1),
		landMaskWidth: columns,
		landMaskHeight: rows,
		tectonics,
		tectonicsWidth: columns,
		tectonicsHeight: rows,
		heightParams: { ...input.heightParams, resolution }
	};
}

/**
 * Shares of valley length, for the valleys of the given orders, lying within
 * 30 degrees of the belt's direction and of its normal. Without `across`,
 * the belt runs east-west; a planet's runs north and south.
 */
export function directionShares(
	valleys: SkeletonValleys,
	keep: (order: number) => boolean,
	inBelt: (y: number, x: number) => boolean = (y) => Math.abs(y - BELT_LATITUDE) < 1.5,
	northward = false
): { along: number; across: number; length: number } {
	let along = 0;
	let across = 0;
	let length = 0;
	for (let a = 0; a < valleys.count; a++) {
		const d = valleys.down[a]!;
		if (d < 0 || !keep(valleys.order[a]!)) continue;
		if (!inBelt((valleys.y[a]! + valleys.y[d]!) / 2, valleys.x[a]!)) continue;
		const [dx, dy] = offsetKm(valleys.x[d]!, valleys.y[d]!, valleys.x[a]!, valleys.y[a]!);
		const l = Math.hypot(dx, dy);
		if (l === 0) continue;
		const c = Math.abs(northward ? dy : dx) / l;
		if (c >= Math.cos(Math.PI / 6)) along += l;
		if (c <= 0.5) across += l;
		length += l;
	}
	return { along: along / length, across: across / length, length };
}

/**
 * The skeleton's input for a preset world at seed `bench-1`, running the
 * pipeline only as far as the intra-plate stage.
 */
export async function presetInput(
	presetId: string,
	params: Partial<SkeletonParams> = {}
): Promise<SkeletonInput> {
	const extent = WORLD_PRESETS.find((p) => p.id === presetId)!.extent;
	const world = createWorld({ seed: 'bench-1', extent });
	for (const step of orderedSteps()) {
		await runStep(world, step.id);
		if (step.id === 'intraplate') break;
	}
	return skeletonInput(world, { ...DEFAULT_SKELETON_PARAMS, ...params }, 'bench-1::skeleton')!;
}
