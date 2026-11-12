import type { StepId } from '$world/model/ids.js';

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
	{ label: string; settings: readonly Setting[] }
> = {
	fine: {
		label: 'Fine',
		settings: [
			['coastline', 'simplify', 0.05],
			['contours', 'simplify', 0.05],
			['relief', 'simplify', 0.05],
			['biomeMap', 'simplify', 0.05],
			['rivers', 'simplify', 0.03],
			['rivers', 'smoothing', 3],
			['regions', 'borderPoints', 12]
		]
	},
	standard: {
		label: 'Standard',
		settings: [
			['coastline', 'simplify', 0.25],
			['contours', 'simplify', 0.25],
			['relief', 'simplify', 0.25],
			['biomeMap', 'simplify', 0.25],
			['rivers', 'simplify', 0.08],
			['rivers', 'smoothing', 2],
			['regions', 'borderPoints', 8]
		]
	},
	coarse: {
		label: 'Coarse',
		settings: [
			['coastline', 'simplify', 0.75],
			['contours', 'simplify', 0.75],
			['relief', 'simplify', 0.75],
			['biomeMap', 'simplify', 0.75],
			['rivers', 'simplify', 0.2],
			['rivers', 'smoothing', 1],
			['regions', 'borderPoints', 4]
		]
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
