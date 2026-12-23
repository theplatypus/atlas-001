import { getClimateGenerator } from '../generation/climate/generator.js';
import { getFlowGenerator } from '../generation/flow/generator.js';
import { getHeightGenerator } from '../generation/height/generator.js';
import { getSkeletonGenerator } from '../skeleton/generator.js';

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
