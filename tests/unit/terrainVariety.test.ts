import { describe, expect, it } from 'vitest';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { FIELD_HEIGHT, FIELD_LAND_MASK } from '../../src/lib/world/model/types.js';
import { signedCoastDistance } from '../../src/lib/world/generation/distanceField.js';
import type { World } from '../../src/lib/world/model/types.js';

// High enough that the grid can represent most of the terrain octaves: below
// about 128 cells the Nyquist clamp drops the fine detail the province
// mechanism uses to tell rough ground from calm, and the contrast narrows.
const RESOLUTION = 192;

async function buildWorld(overrides: Record<string, unknown> = {}): Promise<World> {
	const world = createWorld({ seed: 'variety', createdAt: '2026-01-01T00:00:00.000Z' });
	// Pinned as it was before the Poisson-disc sampler: the limits below
	// were set on this world, and the roughness measured varies with the regions.
	setStepParameter(world, 'controlPoints', 'sampler', 'dart');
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
	// Grids follow the world aspect ratio, so width and height differ.
	const width = height.width;
	const rows = height.height;

	const mask = new Float32Array(width * rows);
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < width; col++) {
			mask[row * width + col] = rawMask.get(
				Math.floor(((row + 0.5) / rows) * rawMask.height),
				Math.floor(((col + 0.5) / width) * rawMask.width)
			);
		}
	}

	const extent = world.metadata.extent;
	const cellWidth = (extent.maxX - extent.minX) / width;
	const distance = signedCoastDistance(mask, {
		width,
		height: rows,
		cellWidth,
		cellHeight: (extent.maxY - extent.minY) / rows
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
			height.data[i + width]! - height.data[i - width]!
		) / 2;

	const blockSlopes: number[] = [];
	const cellSlopes: number[] = [];
	for (let blockRow = 0; blockRow < rows / block; blockRow++) {
		for (let blockCol = 0; blockCol < width / block; blockCol++) {
			let sum = 0;
			let count = 0;
			for (
				let row = blockRow * block + 1;
				row < Math.min((blockRow + 1) * block - 1, rows - 1);
				row++
			) {
				for (
					let col = blockCol * block + 1;
					col < Math.min((blockCol + 1) * block - 1, width - 1);
					col++
				) {
					const i = row * width + col;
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
		// The roughest land is several times rougher than the calmest. Stored
		// mountains are the cell means of the relief skeleton's ground, whose
		// valleys are narrower than a cell, so they read smoother here than
		// they do at close zoom.
		expect(varied.blockSpread).toBeGreaterThan(3.5);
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
		// Terracing shapes the noise uplands. Hotspot swells and old ranges are
		// laid on after it and tilt its treads by design, so they are left out
		// of what this measures.
		const noIntraplate = { hotspotRelief: 0, ancientRelief: 0 };
		const withTerraces = analyse(
			await buildWorld({ terraceStrength: 0.9, terraceSteps: 6, ...noIntraplate })
		);
		const without = analyse(await buildWorld({ terraceStrength: 0, ...noIntraplate }));
		expect(withTerraces.plainsShare).toBeGreaterThan(without.plainsShare);
	});
});
