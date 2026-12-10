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
import {
	FIELD_HOTSPOT_RELIEF,
	FIELD_LAND_MASK,
	FIELD_SUTURE_RELIEF,
	FIELD_TECTONICS
} from '../../../src/lib/world/model/types.js';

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
}

/** A world that is all land, with one straight collision belt running east-west. */
export function beltInput(options: BeltOptions = {}): SkeletonInput {
	const extent = options.extent ?? BELT_EXTENT;
	const width = 96;
	const height = Math.round((width * (extent.maxY - extent.minY)) / (extent.maxX - extent.minX));
	const tectonics = new Float32Array(width * height);
	const peak = options.uplift ?? 0.6;
	const half = options.halfWidth ?? 1.6;
	for (let row = 0; row < height; row++) {
		const y = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
		for (let col = 0; col < width; col++) {
			const x = extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX);
			tectonics[row * width + col] = options.upliftAt
				? options.upliftAt(x, y)
				: peak * Math.exp(-(((y - BELT_LATITUDE) / half) ** 2));
		}
	}
	return {
		seed: 'belt',
		heightSeed: 'belt::height',
		extent,
		landMask: new Float32Array(width * height).fill(1),
		landMaskWidth: width,
		landMaskHeight: height,
		heightParams: {
			...heightStep.defaultParams,
			resolution: 104,
			...options.height
		} as HeightParams,
		params: { ...DEFAULT_SKELETON_PARAMS, pointBudget: 30_000, ...options.params },
		tectonics,
		tectonicsWidth: width,
		tectonicsHeight: height
	};
}

/**
 * Shares of valley length, for the valleys of the given orders, lying within
 * 30 degrees of the belt's direction (east-west) and of its normal.
 */
export function directionShares(
	valleys: SkeletonValleys,
	keep: (order: number) => boolean,
	inBelt: (y: number) => boolean = (y) => Math.abs(y - BELT_LATITUDE) < 1.5
): { along: number; across: number; length: number } {
	let along = 0;
	let across = 0;
	let length = 0;
	for (let a = 0; a < valleys.count; a++) {
		const d = valleys.down[a]!;
		if (d < 0 || !keep(valleys.order[a]!)) continue;
		if (!inBelt((valleys.y[a]! + valleys.y[d]!) / 2)) continue;
		const [dx, dy] = offsetKm(valleys.x[d]!, valleys.y[d]!, valleys.x[a]!, valleys.y[a]!);
		const l = Math.hypot(dx, dy);
		if (l === 0) continue;
		const c = Math.abs(dx) / l;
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
	const landMask = world.fields.require(FIELD_LAND_MASK);
	const tectonics = world.fields.require(FIELD_TECTONICS);
	const hotspot = world.fields.require(FIELD_HOTSPOT_RELIEF);
	const suture = world.fields.require(FIELD_SUTURE_RELIEF);
	return {
		seed: 'bench-1',
		heightSeed: 'bench-1::height',
		extent,
		landMask: landMask.data,
		landMaskWidth: landMask.width,
		landMaskHeight: landMask.height,
		heightParams: world.pipeline.stepParams.height as HeightParams,
		params: { ...DEFAULT_SKELETON_PARAMS, ...params },
		tectonics: tectonics.data,
		tectonicsWidth: tectonics.width,
		tectonicsHeight: tectonics.height,
		hotspotRelief: hotspot.data,
		sutureRelief: suture.data,
		intraplateWidth: hotspot.width,
		intraplateHeight: hotspot.height
	};
}
