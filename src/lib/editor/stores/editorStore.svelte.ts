import type { ControlPointId, RegionId, StepId } from '$world/model/ids.js';
import { nextManualControlPointId } from '$world/model/ids.js';
import type { ArtifactState, World } from '$world/model/types.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	FIELD_HEIGHT,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS
} from '$world/model/types.js';
import { createWorld, recordEdit, setStepParameter } from '$world/model/world.js';
import { STEPS, getStep } from '$world/pipeline/registry.js';
import {
	artifactState,
	invalidateDownstream,
	runStale,
	runStep,
	runStepAndDownstream
} from '$world/pipeline/pipeline.js';
import { worldSerializer } from '$world/serialization/serializer.js';

export type Selection =
	{ kind: 'region'; id: RegionId } | { kind: 'controlPoint'; id: ControlPointId } | null;

export const DEFAULT_SEED = 'atlas-01';

/**
 * Editor state.
 *
 * The canonical world is a plain object held privately: it is never wrapped in
 * `$state`, so Graphology instances and TypedArrays are not proxied and no
 * generation code can accidentally depend on Svelte reactivity. UI reactivity
 * is driven by a `version` counter bumped whenever the world changes.
 */
class EditorStore {
	#world: World = createWorld({ seed: DEFAULT_SEED });

	version = $state(0);
	selection = $state<Selection>(null);
	busy = $state(false);
	message = $state('Empty world. Generate the control points to begin.');
	/** How region polygons are coloured. */
	baseLayer = $state<'plain' | 'land' | 'debug'>('land');
	/** Which field is drawn underneath the regions, if any. */
	fieldLayer = $state<'none' | 'elevation'>('elevation');
	hillshade = $state(true);
	showControlPoints = $state(true);
	showAdjacency = $state(false);
	/** Regenerate stale stages automatically after an edit (on drag end, not during). */
	liveUpdate = $state(true);

	get world(): World {
		return this.#world;
	}

	/**
	 * Reads the version counter so the calling getter re-runs when the world
	 * changes. The world itself is not reactive on purpose.
	 */
	#track(): number {
		return this.version;
	}

	get seed(): string {
		this.#track();
		return this.#world.metadata.seed;
	}

	bump(message?: string): void {
		this.version += 1;
		if (message !== undefined) this.message = message;
	}

	stateOf(artifactId: string): ArtifactState {
		this.#track();
		return artifactState(this.#world, artifactId);
	}

	paramsOf(stepId: StepId): Record<string, unknown> {
		this.#track();
		return { ...getStep(stepId).defaultParams, ...(this.#world.pipeline.stepParams[stepId] ?? {}) };
	}

	provenanceOf(stepId: StepId) {
		this.#track();
		return this.#world.pipeline.provenance[stepId];
	}

	// --- world lifecycle -------------------------------------------------

	/**
	 * Discards the current world and generates a fresh one.
	 *
	 * This always rebuilds, even when the seed text is unchanged, so the button
	 * doubles as a reset. It runs the pipeline straight away: asking for a new
	 * world and getting a blank map is not a useful outcome.
	 */
	async newWorld(seed: string): Promise<void> {
		this.#world = createWorld({ seed });
		this.selection = null;
		this.bump(`New world from seed "${seed}" — generating…`);
		await this.runAll();
	}

	setSeed(seed: string): void {
		void this.newWorld(seed);
	}

	// --- pipeline --------------------------------------------------------

	async run(stepId: StepId): Promise<void> {
		await this.#guard(async () => {
			const result = await runStep(this.#world, stepId);
			this.bump(
				`${getStep(stepId).label}: ${formatCounts(result.counts)} in ${result.durationMs.toFixed(1)} ms` +
					(result.replayedEdits > 0 ? ` (${result.replayedEdits} edits replayed)` : '')
			);
		});
	}

	async runDownstream(stepId: StepId): Promise<void> {
		await this.#guard(async () => {
			const results = await runStepAndDownstream(this.#world, stepId);
			const total = results.reduce((sum, r) => sum + r.durationMs, 0);
			this.bump(`Regenerated ${results.length} stage(s) in ${total.toFixed(1)} ms.`);
		});
	}

	async runAll(): Promise<void> {
		await this.#guard(async () => {
			const results = await runStale(this.#world);
			if (results.length === 0) {
				this.bump('Everything is already up to date.');
				return;
			}
			const total = results.reduce((sum, r) => sum + r.durationMs, 0);
			this.bump(`Computed ${results.length} stage(s) in ${total.toFixed(1)} ms.`);
		});
	}

	setParam(stepId: StepId, key: string, value: unknown): void {
		setStepParameter(this.#world, stepId, key, value);
		this.bump(`${getStep(stepId).label}: ${key} = ${String(value)}`);
		if (this.liveUpdate) void this.runAll();
	}

	resetParams(stepId: StepId): void {
		const step = getStep(stepId);
		for (const [key, value] of Object.entries(step.defaultParams)) {
			setStepParameter(this.#world, stepId, key, value);
		}
		this.bump(`${step.label}: parameters reset.`);
	}

	async #guard(fn: () => Promise<void>): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		try {
			await fn();
		} catch (error) {
			this.bump(`Error: ${error instanceof Error ? error.message : String(error)}`);
		} finally {
			this.busy = false;
			this.version += 1;
		}
	}

	// --- editing ---------------------------------------------------------

	moveControlPoint(pointId: ControlPointId, x: number, y: number): void {
		recordEdit(this.#world, {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId,
			x,
			y
		});
		// The control point graph is still valid (the edit was applied in
		// place); everything derived from it is not.
		invalidateDownstream(this.#world, ARTIFACT_CONTROL_POINTS);
		this.bump(`Moved ${pointId}.`);
		if (this.liveUpdate) void this.runAll();
	}

	addControlPoint(x: number, y: number): ControlPointId {
		const pointId = nextManualControlPointId(this.#world.metadata.counters);
		recordEdit(this.#world, {
			kind: 'addControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId,
			x,
			y
		});
		invalidateDownstream(this.#world, ARTIFACT_CONTROL_POINTS);
		this.selection = { kind: 'controlPoint', id: pointId };
		this.bump(`Added ${pointId}.`);
		if (this.liveUpdate) void this.runAll();
		return pointId;
	}

	removeControlPoint(pointId: ControlPointId): void {
		recordEdit(this.#world, {
			kind: 'removeControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId
		});
		invalidateDownstream(this.#world, ARTIFACT_CONTROL_POINTS);
		if (this.selection?.kind === 'controlPoint' && this.selection.id === pointId) {
			this.selection = null;
		}
		this.bump(`Removed ${pointId}.`);
		if (this.liveUpdate) void this.runAll();
	}

	toggleControlPointLock(pointId: ControlPointId): void {
		const graph = this.#world.graphs.get(GRAPH_CONTROL_POINTS);
		const locked = graph?.getNodeAttribute(pointId, 'locked') === true;
		recordEdit(this.#world, {
			kind: 'setControlPointLock',
			target: ARTIFACT_CONTROL_POINTS,
			pointId,
			locked: !locked
		});
		this.bump(`${pointId} ${locked ? 'unlocked' : 'locked'}.`);
	}

	// --- selection -------------------------------------------------------

	selectRegion(id: RegionId): void {
		this.selection = { kind: 'region', id };
		this.version += 1;
	}

	selectControlPoint(id: ControlPointId): void {
		this.selection = { kind: 'controlPoint', id };
		this.version += 1;
	}

	clearSelection(): void {
		this.selection = null;
		this.version += 1;
	}

	/** Region that corresponds to the current selection, in either direction. */
	get selectedRegionId(): RegionId | null {
		this.#track();
		const selection = this.selection;
		if (!selection) return null;
		if (selection.kind === 'region') return selection.id;
		const regions = this.#world.graphs.get(GRAPH_REGIONS);
		if (!regions) return null;
		let found: RegionId | null = null;
		regions.forEachNode((nodeId, attributes) => {
			if (found) return;
			if (attributes.sourceControlPointId === selection.id) found = nodeId as RegionId;
		});
		return found;
	}

	get selectedControlPointId(): ControlPointId | null {
		this.#track();
		const selection = this.selection;
		if (!selection) return null;
		if (selection.kind === 'controlPoint') return selection.id;
		const regions = this.#world.graphs.get(GRAPH_REGIONS);
		if (!regions?.hasNode(selection.id)) return null;
		return regions.getNodeAttribute(selection.id, 'sourceControlPointId') as ControlPointId;
	}

	// --- serialization ---------------------------------------------------

	exportJson(): string {
		return worldSerializer.stringify(this.#world);
	}

	importJson(text: string): void {
		this.#world = worldSerializer.parse(text);
		this.selection = null;
		this.bump(`Loaded world "${this.#world.metadata.name}".`);
	}

	// --- derived world data ----------------------------------------------

	/** The height field, or undefined until the elevation stage has run. */
	get heightField() {
		this.#track();
		return this.#world.fields.get(FIELD_HEIGHT);
	}

	/** Toggles a region between land and ocean and records it as an override. */
	toggleRegionLand(regionId: RegionId): void {
		const regions = this.#world.graphs.get(GRAPH_REGIONS);
		if (!regions?.hasNode(regionId)) return;
		const land = regions.getNodeAttribute(regionId, 'land') === true;
		recordEdit(this.#world, {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId,
			land: !land
		});
		// The mask itself stays valid: the override was applied in place.
		invalidateDownstream(this.#world, ARTIFACT_LAND_MASK);
		this.bump(`${regionId} set to ${land ? 'ocean' : 'land'}.`);
		if (this.liveUpdate) void this.runAll();
	}
}

function formatCounts(counts: Record<string, number>): string {
	const entries = Object.entries(counts);
	if (entries.length === 0) return 'done';
	return entries.map(([k, v]) => `${v} ${k}`).join(', ');
}

export const editor = new EditorStore();

/** Component-side counterpart of the store's internal `#track`. */
export function trackWorld(): number {
	return editor.version;
}
export { STEPS, ARTIFACT_CONTROL_POINTS, ARTIFACT_REGIONS, ARTIFACT_LAND_MASK, ARTIFACT_HEIGHT };
