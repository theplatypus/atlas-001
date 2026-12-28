import type {
	ArtifactId,
	ControlPointId,
	EditId,
	RegionId,
	SkeletonAnchorId,
	StepId,
	ValleyId
} from './ids.js';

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
	/**
	 * Set when a planet is upgraded to a grid on which what the edit names is
	 * gone, or is another place of the same name. It stays in the log and is
	 * never replayed.
	 */
	lost?: true;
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

/**
 * Sets how a tectonic plate moves: its speed and heading at its centre.
 *
 * Replayed onto the plates whenever they are regenerated, so the boundaries,
 * mountains and trenches downstream follow the motion as set. If the plate no
 * longer exists - its seed region changed, or the plate count did - the edit
 * simply does nothing.
 */
export interface SetPlateMotion extends WorldEditBase {
	kind: 'setPlateMotion';
	plateId: string;
	/** cm per year. */
	speed: number;
	/** Degrees clockwise from north. */
	heading: number;
}

/**
 * Moves a hotspot. Replayed onto the hotspots whenever they are regenerated;
 * if the hotspot is no longer there - a lower count, say - it does nothing.
 */
export interface MoveHotspot extends WorldEditBase {
	kind: 'moveHotspot';
	hotspotId: string;
	x: number;
	y: number;
}

/** Adds a hotspot by hand, with an `hs_m####` id. */
export interface AddHotspot extends WorldEditBase {
	kind: 'addHotspot';
	hotspotId: string;
	x: number;
	y: number;
}

/** Removes a hotspot, generated or added by hand. */
export interface RemoveHotspot extends WorldEditBase {
	kind: 'removeHotspot';
	hotspotId: string;
}

/**
 * Moves an anchor of the relief skeleton, a ridge's or a valley's, keeping
 * its elevation. A confluence is one anchor shared by the valleys meeting
 * there, so every tributary's mouth moves with it; the curves' other anchors
 * stay put. A trunk's outlet, where water leaves the skeleton, does not move.
 * Replayed whenever the skeleton is regenerated; if the anchor is no longer
 * there, it does nothing.
 */
export interface MoveSkeletonAnchor extends WorldEditBase {
	kind: 'moveSkeletonAnchor';
	anchorId: SkeletonAnchorId;
	x: number;
	y: number;
}

/**
 * Removes a valley of the relief skeleton and every valley joining it
 * upstream, leaving the high ground where they ran. The anchor where it
 * joins its parent stays, and so do the ridges.
 */
export interface RemoveValley extends WorldEditBase {
	kind: 'removeValley';
	valleyId: ValleyId;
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
	| SetPlateMotion
	| MoveHotspot
	| AddHotspot
	| RemoveHotspot
	| MoveSkeletonAnchor
	| RemoveValley
	| SetStepParameter;

export type WorldEditKind = WorldEdit['kind'];

/** Omit that distributes over a union instead of collapsing it. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An edit as authored by the caller: the log assigns id and timestamp. */
export type WorldEditDraft = DistributiveOmit<WorldEdit, 'id' | 'createdAt'> & {
	createdAt?: string;
};
