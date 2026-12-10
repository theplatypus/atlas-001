import type { ArtifactId, StepId } from '../model/ids.js';
import type { AnyGenerationStep, ArtifactContents, GenerationStep } from './step.js';
import { controlPointsStep } from '../generation/steps/controlPoints.js';
import { regionsStep } from '../generation/steps/regions.js';
import { landMaskStep } from '../generation/steps/landMask.js';
import { platesStep } from '../generation/steps/plates.js';
import { tectonicsStep } from '../generation/steps/tectonics.js';
import { hotspotsStep } from '../generation/steps/hotspots.js';
import { intraplateStep } from '../generation/steps/intraplate.js';
import { skeletonStep } from '../generation/steps/skeleton.js';
import { heightStep } from '../generation/steps/height.js';
import { coastlineStep } from '../generation/steps/coastline.js';
import { reliefStep } from '../generation/steps/relief.js';
import { flowStep } from '../generation/steps/flow.js';
import { riversStep } from '../generation/steps/rivers.js';
import { climateStep } from '../generation/steps/climate.js';
import { waterStep } from '../generation/steps/water.js';
import { biomesStep } from '../generation/steps/biomes.js';
import { biomeMapStep } from '../generation/steps/biomeMap.js';

/**
 * Ordered pipeline definition.
 *
 * Order here is only the default presentation order; the actual execution order
 * is derived from the input/output dependencies below.
 */
export const STEPS: AnyGenerationStep[] = [
	controlPointsStep as unknown as AnyGenerationStep,
	regionsStep as unknown as AnyGenerationStep,
	landMaskStep as unknown as AnyGenerationStep,
	platesStep as unknown as AnyGenerationStep,
	tectonicsStep as unknown as AnyGenerationStep,
	hotspotsStep as unknown as AnyGenerationStep,
	intraplateStep as unknown as AnyGenerationStep,
	skeletonStep as unknown as AnyGenerationStep,
	heightStep as unknown as AnyGenerationStep,
	coastlineStep as unknown as AnyGenerationStep,
	reliefStep as unknown as AnyGenerationStep,
	flowStep as unknown as AnyGenerationStep,
	climateStep as unknown as AnyGenerationStep,
	waterStep as unknown as AnyGenerationStep,
	riversStep as unknown as AnyGenerationStep,
	biomesStep as unknown as AnyGenerationStep,
	biomeMapStep as unknown as AnyGenerationStep
];

export function getStep(id: StepId): AnyGenerationStep {
	const step = STEPS.find((s) => s.id === id);
	if (!step) throw new Error(`Unknown generation step: ${id}`);
	return step;
}

export function stepProducing(artifactId: ArtifactId): AnyGenerationStep | undefined {
	return STEPS.find((s) => s.outputs.includes(artifactId));
}

/** What an artifact is made of, as the step producing it declares; undefined if none does. */
export function artifactContents(
	artifactId: ArtifactId,
	steps: AnyGenerationStep[] = STEPS
): ArtifactContents | undefined {
	return steps.find((s) => s.outputs.includes(artifactId))?.contents[artifactId];
}

/** artifact -> artifacts that directly depend on it. */
export function buildArtifactDependents(
	steps: AnyGenerationStep[] = STEPS
): Map<ArtifactId, Set<ArtifactId>> {
	const dependents = new Map<ArtifactId, Set<ArtifactId>>();
	for (const step of steps) {
		for (const input of step.inputs) {
			const set = dependents.get(input) ?? new Set<ArtifactId>();
			for (const output of step.outputs) set.add(output);
			dependents.set(input, set);
		}
	}
	return dependents;
}

export function allArtifactIds(steps: AnyGenerationStep[] = STEPS): ArtifactId[] {
	const ids = new Set<ArtifactId>();
	for (const step of steps) {
		for (const id of step.inputs) ids.add(id);
		for (const id of step.outputs) ids.add(id);
	}
	return [...ids];
}

export type { GenerationStep };
