import type { RowKernel } from './rows.js';
import { halfLandRows, heightRows } from '../generation/height/computeHeight.js';
import { landMaskRows } from '../generation/steps/landMask.js';
import { sampleCurves } from '../skeleton/evaluate.js';
import { climateAir, climateSurface, climateWater } from '../generation/climate/computeClimate.js';

import { climateSites } from '../generation/climate/onSphere.js';

/**
 * Every row kernel a pool can run, by name. The pool's threads load this
 * module, so a kernel listed here must stay free of DOM and world-model
 * dependencies, like the stage kernels it comes from.
 */
export const ROW_KERNELS: Record<string, RowKernel<never>> = {
	halfLandRows: halfLandRows as RowKernel<never>,
	heightRows: heightRows as RowKernel<never>,
	landMaskRows: landMaskRows as RowKernel<never>,
	sampleCurves: sampleCurves as RowKernel<never>,
	climateAir: climateAir as RowKernel<never>,
	climateSurface: climateSurface as RowKernel<never>,
	climateWater: climateWater as RowKernel<never>,
	climateSites: climateSites as RowKernel<never>
};
