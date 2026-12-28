import type { StepId } from '$world/model/ids.js';
import type { World } from '$world/model/types.js';

/**
 * How finely vector features are drawn, as one control.
 *
 * Not a hidden global: each preset is just a set of ordinary stage
 * parameters, written where they always lived, so every stage's provenance
 * still records exactly the detail it was drawn at - and anyone can still
 * tune one stage on its own, which shows up here as "custom".
 *
 * Standard is the stages' own defaults.
 */
export type GeometryDetail = 'fine' | 'standard' | 'coarse';

type Setting = readonly [step: StepId, key: string, value: number];

export const GEOMETRY_DETAIL: Record<
	GeometryDetail,
	{
		settings: readonly Setting[];
		/** How far a contour line may move to drop a vertex, in grid cells: a view setting. */
		contourSimplify: number;
	}
> = {
	fine: {
		settings: [
			['coastline', 'simplify', 0.05],
			['relief', 'simplify', 0.05],
			['biomeMap', 'simplify', 0.05],
			['rivers', 'simplify', 0.03],
			['rivers', 'smoothing', 4],
			['regions', 'borderPoints', 12]
		],
		contourSimplify: 0.05
	},
	standard: {
		settings: [
			['coastline', 'simplify', 0.25],
			['relief', 'simplify', 0.25],
			['biomeMap', 'simplify', 0.25],
			['rivers', 'simplify', 0.08],
			['rivers', 'smoothing', 3],
			['regions', 'borderPoints', 8]
		],
		contourSimplify: 0.25
	},
	coarse: {
		settings: [
			['coastline', 'simplify', 0.75],
			['relief', 'simplify', 0.75],
			['biomeMap', 'simplify', 0.75],
			['rivers', 'simplify', 0.2],
			['rivers', 'smoothing', 2],
			['regions', 'borderPoints', 4]
		],
		contourSimplify: 0.75
	}
};

/** The preset the given parameters match, or 'custom' if they match none. */
export function matchingDetail(
	paramsOf: (step: StepId) => Record<string, unknown>
): GeometryDetail | 'custom' {
	for (const [level, preset] of Object.entries(GEOMETRY_DETAIL) as [
		GeometryDetail,
		(typeof GEOMETRY_DETAIL)[GeometryDetail]
	][]) {
		if (preset.settings.every(([step, key, value]) => paramsOf(step)[key] === value)) return level;
	}
	return 'custom';
}

const STORED_AS = 'atlas-001:detail';

/** The detail this browser draws new worlds at: standard until another is chosen. */
export function preferredDetail(): GeometryDetail {
	try {
		const stored = localStorage.getItem(STORED_AS);
		if (stored !== null && Object.hasOwn(GEOMETRY_DETAIL, stored)) return stored as GeometryDetail;
	} catch {
		// No storage here, or it is refused.
	}
	return 'standard';
}

export function rememberDetail(level: GeometryDetail): void {
	try {
		localStorage.setItem(STORED_AS, level);
	} catch {
		// Storage is refused in some private windows: the choice lasts for this world.
	}
}

/**
 * Starts a new world at the preferred detail. Written as the parameters it is
 * made with, like those sized to its extent, and not as edits of it.
 */
export function startAtPreferredDetail(world: World): World {
	const level = preferredDetail();
	if (level !== 'standard') {
		for (const [step, key, value] of GEOMETRY_DETAIL[level].settings) {
			world.pipeline.stepParams[step] = { ...world.pipeline.stepParams[step], [key]: value };
		}
	}
	return world;
}
