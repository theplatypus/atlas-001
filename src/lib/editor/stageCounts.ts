import type { Catalogue } from '$i18n/en.js';
import type { Kind } from '$i18n/numbers.js';

/** The counts of a stage that are measures, and of what. The others are numbers of things. */
const MEASURES: Readonly<Record<string, Kind>> = {
	minElevation: 'elevation',
	maxElevation: 'elevation',
	minTemperature: 'temperature',
	maxTemperature: 'temperature',
	maxRainfall: 'rainfall'
};

/** What a stage counted, as a list: "312 regions, 905 adjacencies". */
export function writeCounts(text: Catalogue, counts: Record<string, number>): string {
	return text.numbers.list(
		Object.entries(counts).map(([key, value]) => {
			const kind = MEASURES[key];
			const number = kind ? text.numbers.write(kind, value, 0) : text.numbers.plain(value);
			return `${number} ${text.counted(key, value)}`;
		})
	);
}
