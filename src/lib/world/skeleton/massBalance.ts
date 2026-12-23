import type { PreclimateSample } from './preclimate.js';

/** Ice melted by one day of one degree above freezing, mm of water: Earth's glaciers melt 3 to 8. */
export const DEGREE_DAY_MELT = 6;
const DAYS_PER_MONTH = 365.25 / 12;
/** cos(2 pi k / 12): how far a month `k` months from the warmest stands from the middle of the year. */
const MONTH_COS = Array.from({ length: 7 }, (_, k) => Math.cos((Math.PI * k) / 6));
/** How many months stand `k` months from the warmest. */
const MONTH_COUNT = [1, 2, 2, 2, 2, 2, 1];

/**
 * What a glacier gains in a year at `ground` metres, mm of water: the snow
 * of the months at or below freezing, less what the warmer ones melt. The
 * months follow a cosine from the coldest to the warmest. The snowline is
 * where it crosses zero, lower where more snow falls and higher where the
 * summers are warm.
 */
export function iceBalance(climate: PreclimateSample, ground: number): number {
	const cooling = (climate.lapse * ground) / 1000;
	const middle = (climate.warmest + climate.coldest) / 2 - cooling;
	const swing = (climate.warmest - climate.coldest) / 2;
	// Far below the snowline no month freezes: all melt, and no snow.
	if (middle - swing > 0) return -DEGREE_DAY_MELT * DAYS_PER_MONTH * 12 * middle;
	let frozen = 0;
	let degrees = 0;
	for (let k = 0; k < 7; k++) {
		const t = middle + swing * MONTH_COS[k]!;
		if (t <= 0) frozen += MONTH_COUNT[k]!;
		else degrees += MONTH_COUNT[k]! * t;
	}
	return (climate.rainfall * frozen) / 12 - DEGREE_DAY_MELT * DAYS_PER_MONTH * degrees;
}
