import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { FIELD_HEIGHT, FIELD_LAND_MASK } from '../../src/lib/world/model/types.js';
import { signedCoastDistance } from '../../src/lib/world/generation/distanceField.js';
import type { World } from '../../src/lib/world/model/types.js';

const RESOLUTION = 128;

async function buildWorld(overrides: Record<string, unknown> = {}): Promise<World> {
	const world = createWorld({ seed: 'variety', createdAt: '2026-01-01T00:00:00.000Z' });
	world.pipeline.stepParams.landMask = {
		...world.pipeline.stepParams.landMask,
		resolution: RESOLUTION
	};
	world.pipeline.stepParams.height = {
		...world.pipeline.stepParams.height,
		resolution: RESOLUTION,
		...overrides
	};
	await runStale(world);
	return world;
}

interface TerrainStats {
	/** Correlation between distance to the coast and elevation, over land. */
	coastCorrelation: number;
	/** Ratio of the roughest to the calmest land block: how varied the world is. */
	blockSpread: number;
	/** Share of land cells gentle enough to read as plains. */
	plainsShare: number;
}

/** Resamples the mask onto the height grid and measures terrain character. */
function analyse(world: World): TerrainStats {
	const height = world.fields.require(FIELD_HEIGHT);
	const rawMask = world.fields.require(FIELD_LAND_MASK);
	const size = height.width;

	const mask = new Float32Array(size * size);
	for (let row = 0; row < size; row++) {
		for (let col = 0; col < size; col++) {
			mask[row * size + col] = rawMask.get(
				Math.floor(((row + 0.5) / size) * rawMask.height),
				Math.floor(((col + 0.5) / size) * rawMask.width)
			);
		}
	}

	const extent = world.metadata.extent;
	const cellWidth = (extent.maxX - extent.minX) / size;
	const distance = signedCoastDistance(mask, {
		width: size,
		height: size,
		cellWidth,
		cellHeight: (extent.maxY - extent.minY) / size
	});

	const distances: number[] = [];
	const elevations: number[] = [];
	for (let i = 0; i < mask.length; i++) {
		if (mask[i]! < 0.5) continue;
		distances.push(distance[i]!);
		elevations.push(height.data[i]!);
	}

	const mean = (values: number[]): number => values.reduce((s, v) => s + v, 0) / values.length;
	const meanD = mean(distances);
	const meanE = mean(elevations);
	let covariance = 0;
	let varianceD = 0;
	let varianceE = 0;
	for (let i = 0; i < distances.length; i++) {
		covariance += (distances[i]! - meanD) * (elevations[i]! - meanE);
		varianceD += (distances[i]! - meanD) ** 2;
		varianceE += (elevations[i]! - meanE) ** 2;
	}

	// Mean slope per block of land, as metres per cell.
	const block = 16;
	const slopeAt = (i: number): number =>
		Math.hypot(
			height.data[i + 1]! - height.data[i - 1]!,
			height.data[i + size]! - height.data[i - size]!
		) / 2;

	const blockSlopes: number[] = [];
	const cellSlopes: number[] = [];
	for (let blockRow = 0; blockRow < size / block; blockRow++) {
		for (let blockCol = 0; blockCol < size / block; blockCol++) {
			let sum = 0;
			let count = 0;
			for (let row = blockRow * block + 1; row < (blockRow + 1) * block - 1; row++) {
				for (let col = blockCol * block + 1; col < (blockCol + 1) * block - 1; col++) {
					const i = row * size + col;
					if (mask[i]! < 0.5) continue;
					const slope = slopeAt(i);
					sum += slope;
					count += 1;
					cellSlopes.push(slope);
				}
			}
			// Only blocks that are mostly land say anything about terrain character.
			if (count > block * 4) blockSlopes.push(sum / count);
		}
	}
	blockSlopes.sort((a, b) => a - b);
	const percentile = (p: number): number => blockSlopes[Math.floor(p * (blockSlopes.length - 1))]!;

	// One cell spans tens of kilometres, so "plains" means gentle, not level.
	const plainsThreshold = 20 * (RESOLUTION / 256);
	return {
		coastCorrelation: covariance / Math.sqrt(varianceD * varianceE),
		blockSpread: percentile(0.9) / Math.max(percentile(0.1), 1e-6),
		plainsShare: cellSlopes.filter((s) => s < plainsThreshold).length / cellSlopes.length
	};
}

describe('terrain variety', () => {
	it('does not make elevation a near-function of distance to the coast', async () => {
		// Before provinces, warping and redistribution this correlation was 0.95:
		// the whole continent was a dome centred on the landmass.
		const stats = analyse(await buildWorld());
		expect(stats.coastCorrelation).toBeLessThan(0.8);
	});

	it('produces distinctly calm and distinctly mountainous provinces', async () => {
		const varied = analyse(await buildWorld());
		const uniform = analyse(
			await buildWorld({
				reliefVariation: 0,
				terraceStrength: 0,
				warpStrength: 0,
				redistribution: 1
			})
		);
		// The roughest land is several times rougher than the calmest.
		expect(varied.blockSpread).toBeGreaterThan(4);
		// And that spread is what the relief parameters buy us.
		expect(varied.blockSpread).toBeGreaterThan(uniform.blockSpread);
		expect(varied.plainsShare).toBeGreaterThan(uniform.plainsShare);
	});

	it('turning relief variation off gives back uniform terrain', async () => {
		const uniform = analyse(await buildWorld({ reliefVariation: 0 }));
		// Every part of the world ends up with much the same roughness.
		expect(uniform.blockSpread).toBeLessThan(6);
	});

	it('terracing flattens ground that would otherwise slope', async () => {
		const withTerraces = analyse(await buildWorld({ terraceStrength: 0.9, terraceSteps: 6 }));
		const without = analyse(await buildWorld({ terraceStrength: 0 }));
		expect(withTerraces.plainsShare).toBeGreaterThan(without.plainsShare);
	});
});
