import type { ArtifactId, StepId } from '../model/ids.js';
import type { ArtifactState, PipelineState, World } from '../model/types.js';
import { RngSource, digestJson } from '../generation/rng.js';
import { applyPatch } from './applyPatch.js';
import { replayEditsFor } from './replayEdits.js';
import {
	STEPS,
	artifactContents,
	buildArtifactDependents,
	getStep,
	stepProducing
} from './registry.js';
import type { AnyGenerationStep } from './step.js';
import { graphMemo } from '../model/graphMemo.js';
import { digestField, digestGeometries, digestGraph, digestParts } from './digest.js';

export function createPipelineState(steps: AnyGenerationStep[] = STEPS): PipelineState {
	const artifacts: PipelineState['artifacts'] = {};
	const stepParams: PipelineState['stepParams'] = {};
	for (const step of steps) {
		stepParams[step.id] = { ...step.defaultParams };
		for (const output of step.outputs) {
			artifacts[output] = { id: output, state: 'missing', producedBy: step.id };
		}
	}
	for (const step of steps) {
		for (const input of step.inputs) {
			artifacts[input] ??= { id: input, state: 'missing', producedBy: null };
		}
	}
	return { artifacts, stepParams, provenance: {} };
}

/**
 * The steps that read another step's parameters, besides it: those reading
 * all of them, and, given `key`, those reading that one. Without `key`, every
 * step reading any of them.
 */
export function stepsReadingParamsOf(
	stepId: StepId,
	key?: string,
	steps: AnyGenerationStep[] = STEPS
): StepId[] {
	return steps
		.filter((step) =>
			step.paramInputs?.some((input) =>
				typeof input === 'string'
					? input === stepId
					: input.step === stepId && (key === undefined || input.keys.includes(key))
			)
		)
		.map((step) => step.id);
}

export function artifactState(world: World, id: ArtifactId): ArtifactState {
	return world.pipeline.artifacts[id]?.state ?? 'missing';
}

function setState(world: World, id: ArtifactId, state: ArtifactState, error?: string): void {
	const record = world.pipeline.artifacts[id] ?? {
		id,
		state: 'missing',
		producedBy: stepProducing(id)?.id ?? null
	};
	record.state = state;
	if (error === undefined) delete record.error;
	else record.error = error;
	world.pipeline.artifacts[id] = record;
}

/**
 * Marks every artifact downstream of `id` dirty.
 *
 * `id` itself is left untouched: the caller decides whether the changed
 * artifact is now dirty (a parameter changed) or still valid (a manual edit was
 * applied in place).
 */
export function invalidateDownstream(
	world: World,
	id: ArtifactId,
	steps: AnyGenerationStep[] = STEPS
): ArtifactId[] {
	const dependents = buildArtifactDependents(steps);
	const touched: ArtifactId[] = [];
	const queue = [...(dependents.get(id) ?? [])];
	const seen = new Set<ArtifactId>([id]);
	while (queue.length > 0) {
		const next = queue.shift()!;
		if (seen.has(next)) continue;
		seen.add(next);
		const current = artifactState(world, next);
		// `missing` stays missing: nothing was ever computed to invalidate.
		if (current !== 'missing') setState(world, next, 'dirty');
		touched.push(next);
		for (const child of dependents.get(next) ?? []) queue.push(child);
	}
	return touched;
}

/** Marks an artifact and everything downstream of it dirty. */
export function invalidateArtifact(
	world: World,
	id: ArtifactId,
	steps: AnyGenerationStep[] = STEPS
): ArtifactId[] {
	if (artifactState(world, id) !== 'missing') setState(world, id, 'dirty');
	return [id, ...invalidateDownstream(world, id, steps)];
}

export interface StepRunResult {
	stepId: StepId;
	durationMs: number;
	counts: Record<string, number>;
	replayedEdits: number;
	/** Edits of its artifacts that no longer find what they name. */
	lostEdits: number;
}

/**
 * Content hash of an artifact, recorded in provenance.
 *
 * Taken over what the producing step declares the artifact is made of - its
 * `contents` - rather than over whatever store entry happens to share the
 * artifact's id: most artifacts are several graphs, fields and geometries, and
 * some (`water`) share their id with none of them. 'missing' when none of it
 * is in the world.
 *
 * Every step hashes all of its inputs and outputs, so this runs dozens of
 * times per pipeline and has to be cheap; it also has to identify the content,
 * or provenance says nothing. See `digest.ts` for how both are met.
 */
export function hashArtifact(
	world: World,
	id: ArtifactId,
	steps: AnyGenerationStep[] = STEPS
): string {
	const contents = artifactContents(id, steps);
	if (!contents) return 'missing';
	const parts: string[] = [];
	let present = false;
	for (const graphId of contents.graphs ?? []) {
		const graph = world.graphs.get(graphId);
		if (graph) present = true;
		parts.push(graph ? graphDigest(graph) : 'missing');
	}
	for (const fieldId of contents.fields ?? []) {
		const field = world.fields.get(fieldId);
		if (field) present = true;
		parts.push(field ? digestField(field) : 'missing');
	}
	for (const prefix of contents.geometryPrefixes ?? []) {
		const ids = world.geometries.idsWithPrefix(prefix);
		if (ids.length > 0) present = true;
		parts.push(digestGeometries(ids.map((g) => [g, world.geometries.require(g)] as const)));
	}
	if (!present) return 'missing';
	// A lone graph or field keeps its own digest, as it was recorded before
	// artifacts declared their contents.
	return parts.length === 1 ? parts[0]! : digestParts(parts);
}

/**
 * A graph's digest, kept until the graph changes.
 *
 * Most steps take a graph they never touch, so it would otherwise be rehashed
 * once per consumer. Fields have no change events - a land override stamps
 * straight into the mask - so they are not kept; one pass over their words
 * is cheap.
 */
const graphDigest = graphMemo(digestGraph);

/** A stage that failed: which one, and what it threw as its `cause`. */
export class StageError extends Error {
	constructor(
		readonly stepId: StepId,
		cause: unknown
	) {
		super(cause instanceof Error ? cause.message : String(cause), { cause });
		this.name = 'StageError';
	}
}

/**
 * Runs one stage, and marks what follows it stale - except after an output
 * that comes out with the hash `unchanged`, the one what follows was made from.
 * `before` is waited for once the stage is marked as computing.
 */
export async function runStep(
	world: World,
	stepId: StepId,
	steps: AnyGenerationStep[] = STEPS,
	unchanged?: string,
	before?: () => Promise<void> | void
): Promise<StepRunResult> {
	const step = steps.find((s) => s.id === stepId) ?? getStep(stepId);
	const params = { ...step.defaultParams, ...(world.pipeline.stepParams[stepId] ?? {}) };

	for (const output of step.outputs) setState(world, output, 'computing');
	await before?.();

	const inputHashes: Record<ArtifactId, string> = {};
	for (const input of step.inputs) inputHashes[input] = hashArtifact(world, input, steps);

	const rng = new RngSource(world.metadata.seed);
	const started = performance.now();
	try {
		const patch = await step.run(world, params, {
			rng,
			seedNamespace: rng.namespaceFor(step.id)
		});
		applyPatch(world, patch);

		// Manual edits are replayed on top of freshly generated artifacts so
		// hand-authored changes survive a regeneration.
		let replayedEdits = 0;
		let lostEdits = 0;
		for (const output of step.outputs) {
			const { applied, lost } = replayEditsFor(world, output);
			replayedEdits += applied;
			lostEdits += lost.length;
		}

		const durationMs = performance.now() - started;
		const outputHashes: Record<ArtifactId, string> = {};
		for (const output of step.outputs) {
			outputHashes[output] = hashArtifact(world, output, steps);
			setState(world, output, 'valid');
		}
		for (const output of step.outputs) {
			if (outputHashes[output] !== unchanged) invalidateDownstream(world, output, steps);
		}
		for (const extra of patch.invalidates ?? []) invalidateArtifact(world, extra, steps);

		const counts = patch.counts ?? {};
		world.pipeline.provenance[stepId] = {
			generatedAt: new Date().toISOString(),
			durationMs,
			parametersHash: digestJson(params),
			inputHashes,
			outputHashes,
			counts,
			notes: patch.notes ?? []
		};
		return { stepId, durationMs, counts, replayedEdits, lostEdits };
	} catch (error) {
		const failed = new StageError(stepId, error);
		for (const output of step.outputs) setState(world, output, 'error', failed.message);
		throw failed;
	}
}

/**
 * Told of each step of a run before it computes, and waited for; `planned` are
 * the steps the run is made of, in order, some of which may turn out not to
 * be needed.
 */
export type BeforeStep = (stepId: StepId, planned: readonly StepId[]) => Promise<void> | void;

/** Whether an output of a step is still to be made. */
const isStale = (world: World, step: AnyGenerationStep): boolean =>
	step.outputs.some((o) => {
		const state = artifactState(world, o);
		return state === 'missing' || state === 'dirty' || state === 'error';
	});

/** Runs every step whose outputs are missing or dirty, in dependency order. */
export async function runStale(
	world: World,
	steps: AnyGenerationStep[] = STEPS,
	before?: BeforeStep
): Promise<StepRunResult[]> {
	const ordered = orderedSteps(steps);
	const planned = ordered.filter((step) => isStale(world, step)).map((step) => step.id);
	const results: StepRunResult[] = [];
	for (const step of ordered) {
		if (!isStale(world, step)) continue;
		const tell = before && (() => before(step.id, planned));
		results.push(await runStep(world, step.id, steps, undefined, tell));
	}
	return results;
}

/** Runs a step and then everything downstream of it. */
export async function runStepAndDownstream(
	world: World,
	stepId: StepId,
	steps: AnyGenerationStep[] = STEPS,
	before?: BeforeStep
): Promise<StepRunResult[]> {
	const ordered = orderedSteps(steps);
	const startIndex = ordered.findIndex((s) => s.id === stepId);
	if (startIndex < 0) throw new Error(`Unknown generation step: ${stepId}`);
	const planned = ordered.slice(startIndex).map((step) => step.id);
	const results: StepRunResult[] = [];
	for (const step of ordered.slice(startIndex)) {
		const tell = before && (() => before(step.id, planned));
		results.push(await runStep(world, step.id, steps, undefined, tell));
	}
	return results;
}

/** Topological order of the steps, derived from their declared artifacts. */
export function orderedSteps(steps: AnyGenerationStep[] = STEPS): AnyGenerationStep[] {
	const remaining = [...steps];
	const produced = new Set<ArtifactId>();
	const ordered: AnyGenerationStep[] = [];
	while (remaining.length > 0) {
		const index = remaining.findIndex((step) =>
			step.inputs.every(
				(input) => produced.has(input) || !steps.some((s) => s.outputs.includes(input))
			)
		);
		if (index < 0) throw new Error('Pipeline contains a dependency cycle');
		const [step] = remaining.splice(index, 1);
		ordered.push(step!);
		for (const output of step!.outputs) produced.add(output);
	}
	return ordered;
}
