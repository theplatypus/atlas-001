import { getClimateGenerator, resetClimateGenerator } from '../generation/climate/generator.js';
import { getFlowGenerator, resetFlowGenerator } from '../generation/flow/generator.js';
import { getHeightGenerator, resetHeightGenerator } from '../generation/height/generator.js';
import { stopRowThreads } from '../parallel/browserPool.js';
import { getSkeletonGenerator, resetSkeletonGenerator } from '../skeleton/generator.js';

/**
 * Starts the workers that run whole stages, in the browser, ahead of the
 * first world: each takes some tens of milliseconds to load.
 */
export function startStageWorkers(): void {
	if (typeof window === 'undefined') return;
	getSkeletonGenerator();
	getHeightGenerator();
	getFlowGenerator();
	getClimateGenerator();
}

/**
 * Stops those workers and the row threads, with the grids and indexes they
 * keep from the last world: hundreds of megabytes for a planet. The next run
 * starts them again, a little slower. Only between runs.
 */
export function stopStageWorkers(): void {
	if (typeof window === 'undefined') return;
	resetSkeletonGenerator();
	resetHeightGenerator();
	resetFlowGenerator();
	resetClimateGenerator();
	stopRowThreads();
}
