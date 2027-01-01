import type { StepId } from '$world/model/ids.js';

/** How far a run of the pipeline is. */
export interface GenerationProgress {
	/** The stage under way. */
	step: StepId;
	/** How much of the run is behind it, 0 to 1. */
	share: number;
}

/**
 * Roughly how long each stage of a planet takes beside the others, out of
 * 100 or so, as timed in Safari on a phone's number of cores. Only the
 * progress shown depends on them.
 */
const WEIGHTS: Record<string, number> = {
	controlPoints: 1,
	regions: 2,
	landMask: 9,
	plates: 1,
	tectonics: 4,
	hotspots: 1,
	intraplate: 1,
	skeleton: 10,
	height: 17,
	coastline: 2,
	relief: 3,
	flow: 4,
	climate: 12,
	water: 2,
	rivers: 10,
	biomes: 3,
	biomeMap: 20
};
const weightOf = (step: StepId): number => WEIGHTS[step] ?? 1;

/** How far a run of the `planned` stages is when it comes to one of them. */
export function progressAt(step: StepId, planned: readonly StepId[]): GenerationProgress {
	const sum = (steps: readonly StepId[]) => steps.reduce((total, id) => total + weightOf(id), 0);
	const behind = Math.max(0, planned.indexOf(step));
	return { step, share: sum(planned.slice(0, behind)) / (sum(planned) || 1) };
}

/** Whether a stage is long enough to be worth showing its name before it holds the page up. */
export const isLong = (step: StepId): boolean => weightOf(step) >= 4;

/** Once the page has been drawn as it now is, or soon in a tab out of sight, which is not. */
export function drawn(): Promise<void> {
	if (typeof requestAnimationFrame === 'undefined') return Promise.resolve();
	return new Promise((resolve) => {
		const late = setTimeout(resolve, 100);
		requestAnimationFrame(() => {
			clearTimeout(late);
			// After the frame, not before it.
			setTimeout(resolve, 0);
		});
	});
}
