import type { ArtifactId, ControlPointId, EditId, RegionId, StepId } from './ids.js';

/**
 * Manual changes are first-class, replayable world data.
 *
 * An edit is a *semantic* operation, never an arbitrary mutation. After a
 * generation step re-runs, the pipeline replays the edits that target the
 * artifacts that step produced, so hand-authored changes survive regeneration.
 */
export interface WorldEditBase {
	id: EditId;
	/** Artifact this edit applies to; used to decide when to replay it. */
	target: ArtifactId;
	createdAt: string;
}

export interface MoveControlPoint extends WorldEditBase {
	kind: 'moveControlPoint';
	pointId: ControlPointId;
	x: number;
	y: number;
}

export interface AddControlPoint extends WorldEditBase {
	kind: 'addControlPoint';
	pointId: ControlPointId;
	x: number;
	y: number;
}

export interface RemoveControlPoint extends WorldEditBase {
	kind: 'removeControlPoint';
	pointId: ControlPointId;
}

export interface SetControlPointLock extends WorldEditBase {
	kind: 'setControlPointLock';
	pointId: ControlPointId;
	locked: boolean;
}

/** Reserved for phase 4; declared now so the edit log format is stable. */
export interface OverrideRegionLandState extends WorldEditBase {
	kind: 'overrideRegionLandState';
	regionId: RegionId;
	land: boolean;
}

/**
 * Moves a river node - a source, confluence or mouth - and bends every reach
 * that meets it to follow.
 *
 * Hydrology is not rerun: this is a cartographic edit on top of what flow
 * routing found, replayed whenever the rivers are regenerated. If that node no
 * longer exists after a regeneration, the edit simply does nothing.
 */
export interface MoveRiverNode extends WorldEditBase {
	kind: 'moveRiverNode';
	nodeId: string;
	x: number;
	y: number;
}

export interface SetStepParameter extends WorldEditBase {
	kind: 'setStepParameter';
	stepId: StepId;
	key: string;
	value: unknown;
}

export type WorldEdit =
	| MoveControlPoint
	| AddControlPoint
	| RemoveControlPoint
	| SetControlPointLock
	| OverrideRegionLandState
	| MoveRiverNode
	| SetStepParameter;

export type WorldEditKind = WorldEdit['kind'];

/** Omit that distributes over a union instead of collapsing it. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An edit as authored by the caller: the log assigns id and timestamp. */
export type WorldEditDraft = DistributiveOmit<WorldEdit, 'id' | 'createdAt'> & {
	createdAt?: string;
};
