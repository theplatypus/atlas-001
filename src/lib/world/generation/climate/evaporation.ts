/**
 * Potential evaporation: how much water the air would take in a year from
 * ground that never runs dry, in mm.
 */

/** From the annual mean alone, as a straight line: the "Mean temperature" model. */
export function potentialEvaporation(temperature: number): number {
	return Math.max(100, 300 + 50 * temperature);
}

/** Month with the longest days in the north, counting January as 0: the solstice, late in June. */
const SOLSTICE = 5.2;
/** Warmest month, north and south of the equator. */
const WARMEST_NORTH = 6;
const WARMEST_SOUTH = 0;
/** cos(2 pi k / 12): how far a month `k` months from the warmest stands from the mean. */
const MONTH_COS = Array.from({ length: 7 }, (_, k) => Math.cos((Math.PI * k) / 6));
/** How many months stand `k` months from the warmest. */
const MONTH_COUNT = [1, 2, 2, 2, 2, 2, 1];
/**
 * The least heat index a year is reckoned with. Thornthwaite's formula
 * divides by it, so a year that barely thaws would otherwise evaporate more
 * in its one month above freezing than a whole summer does.
 */
const LEAST_HEAT_INDEX = 10;
/** Above this, Celsius, evaporation follows Willmott's curve, which levels off. */
const HOT_MONTH = 26.5;
const HOTTEST_MONTH = 37.5;

/** Hours of daylight at the middle of month `month`, on a planet tilted by `tilt` degrees. */
export function dayLength(latitude: number, month: number, tilt: number): number {
	const declination = Math.asin(
		Math.sin((tilt * Math.PI) / 180) * Math.cos((2 * Math.PI * (month - SOLSTICE)) / 12)
	);
	const x = -Math.tan((latitude * Math.PI) / 180) * Math.tan(declination);
	return (24 / Math.PI) * Math.acos(Math.min(1, Math.max(-1, x)));
}

/**
 * Seasonal potential evaporation at one latitude, from the annual mean and
 * the warmest and coldest months: Thornthwaite's formula summed over twelve
 * months that follow a cosine between the two. Months at or below freezing
 * give nothing.
 *
 * Months at the same distance from the warmest share their temperature, so
 * seven are worked out, each weighted by the daylight of the months it
 * stands for.
 */
export function seasonalEvaporation(
	latitude: number,
	tilt: number
): (mean: number, warmest: number, coldest: number) => number {
	const warm = latitude >= 0 ? WARMEST_NORTH : WARMEST_SOUTH;
	const light = MONTH_COS.map((_, k) => {
		const months = k === 0 || k === 6 ? [warm + k] : [warm + k, warm - k];
		// Against a month of thirty days of twelve hours, which the formula is for.
		return months.reduce(
			(sum, m) => sum + (dayLength(latitude, m, tilt) / 12) * (365.25 / 12 / 30),
			0
		);
	});
	const logs = new Float64Array(7);
	return (mean, warmest, coldest) => {
		const amplitude = Math.max(0, (warmest - coldest) / 2);
		// The seasons are not quite a cosine, which can stand a little above the
		// warmest month there is: ground that never thaws gives nothing.
		if (warmest <= 0 || mean + amplitude <= 0) return 0;
		let index = 0;
		let thawed = 0;
		for (; thawed < 7; thawed++) {
			const t = mean + amplitude * MONTH_COS[thawed]!;
			if (t <= 0) break;
			const log = Math.log(t);
			logs[thawed] = log;
			index += MONTH_COUNT[thawed]! * Math.exp(1.514 * (log - LOG_5));
		}
		index = Math.max(index, LEAST_HEAT_INDEX);
		const a = 6.75e-7 * index ** 3 - 7.71e-5 * index ** 2 + 1.792e-2 * index + 0.49239;
		const scale = Math.log(10 / index);
		let total = 0;
		for (let k = 0; k < thawed; k++) {
			const t = mean + amplitude * MONTH_COS[k]!;
			const hot = Math.min(t, HOTTEST_MONTH);
			total +=
				light[k]! *
				(t < HOT_MONTH
					? 16 * Math.exp(a * (logs[k]! + scale))
					: -415.85 + 32.24 * hot - 0.43 * hot * hot);
		}
		return total;
	};
}
const LOG_5 = Math.log(5);
