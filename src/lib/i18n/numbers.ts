import type { ParamSpec, ParamUnit } from '$world/pipeline/step.js';

/**
 * The one place that writes and reads numbers.
 *
 * Callers say what kind of quantity a value is and give it in the unit the
 * world stores; the table below decides how it is shown. No caller names a
 * unit, so a second set of units is a change to this table alone.
 */
export type LanguageId = 'en' | 'fr';

export type Kind =
	| 'elevation'
	| 'distance'
	| 'area'
	| 'temperature'
	| 'temperatureDifference'
	| 'lapseRate'
	| 'rainfall'
	| 'rainfallShift'
	| 'rainfallPerDistance'
	| 'dryingPerDistance'
	| 'flow'
	| 'plateSpeed'
	| 'angle'
	| 'months'
	| 'duration'
	| 'percent'
	| 'cells'
	| 'catchment'
	| 'age'
	| 'heatExchange'
	| 'mapSlope';

/** The units `Intl` does not know, as a language writes them. */
export interface UnitWords {
	squareKilometres: string;
	cubicMetresPerSecond: string;
	perKilometre: string;
	cells: string;
	squareDegrees: string;
	millionYears: string;
	heatExchange: string;
	mapSlope: string;
}

/** Between a number and a unit `Intl` does not write itself. */
const SPACE: Record<LanguageId, string> = { en: ' ', fr: '\u00a0' };
/** Between the degrees and the compass letter of a coordinate: 45°N, 45°\u00a0N. */
const BEFORE_LETTER: Record<LanguageId, string> = { en: '', fr: '\u00a0' };

type Unit = { intl: string; display?: 'short' | 'narrow' | 'long' } | { word: keyof UnitWords };

/** What each kind is stored in, and the decimals it is shown with. */
const KINDS: Record<Kind, { unit: Unit; digits: number }> = {
	// Heights, depths and thicknesses.
	elevation: { unit: { intl: 'meter' }, digits: 0 },
	distance: { unit: { intl: 'kilometer' }, digits: 0 },
	area: { unit: { word: 'squareKilometres' }, digits: 0 },
	temperature: { unit: { intl: 'celsius' }, digits: 1 },
	temperatureDifference: { unit: { intl: 'celsius' }, digits: 1 },
	lapseRate: { unit: { intl: 'celsius-per-kilometer' }, digits: 1 },
	rainfall: { unit: { intl: 'millimeter-per-year' }, digits: 0 },
	rainfallShift: { unit: { intl: 'millimeter' }, digits: 0 },
	rainfallPerDistance: { unit: { intl: 'millimeter-per-kilometer' }, digits: 0 },
	dryingPerDistance: { unit: { word: 'perKilometre' }, digits: 2 },
	flow: { unit: { word: 'cubicMetresPerSecond' }, digits: 0 },
	plateSpeed: { unit: { intl: 'centimeter-per-year' }, digits: 1 },
	angle: { unit: { intl: 'degree', display: 'narrow' }, digits: 0 },
	months: { unit: { intl: 'month', display: 'long' }, digits: 1 },
	duration: { unit: { intl: 'millisecond' }, digits: 1 },
	percent: { unit: { intl: 'percent' }, digits: 0 },
	cells: { unit: { word: 'cells' }, digits: 0 },
	catchment: { unit: { word: 'squareDegrees' }, digits: 1 },
	age: { unit: { word: 'millionYears' }, digits: 0 },
	heatExchange: { unit: { word: 'heatExchange' }, digits: 1 },
	mapSlope: { unit: { word: 'mapSlope' }, digits: 1 }
};

/** The kind a parameter's unit stands for. */
const KIND_OF_UNIT: Record<ParamUnit, Kind> = {
	m: 'elevation',
	mm: 'rainfallShift',
	'mm/yr': 'rainfall',
	'mm/km': 'rainfallPerDistance',
	'/km': 'dryingPerDistance',
	'°': 'angle',
	'°C': 'temperature',
	'°C/km': 'lapseRate',
	'deg²': 'catchment',
	cells: 'cells',
	Myr: 'age',
	'W/m²/K': 'heatExchange'
};

/** What a number parameter measures, or undefined for a bare number. */
export function kindOf(spec: Extract<ParamSpec, { kind: 'number' }>): Kind | undefined {
	if (!spec.unit) return undefined;
	return spec.unit === '°C' && spec.difference ? 'temperatureDifference' : KIND_OF_UNIT[spec.unit];
}

/** A value rounded to some decimals, never as minus zero. */
export function round(value: number, digits: number): number {
	return Number(value.toFixed(digits)) + 0;
}

/** The sixteen points of the compass, from north by the east. */
const COMPASS = 'N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW'.split(' ');
const WEST: Record<LanguageId, string> = { en: 'W', fr: 'O' };

export type Numbers = ReturnType<typeof numbersFor>;

/** Writes and reads numbers as a language does. */
export function numbersFor(language: LanguageId, words: UnitWords) {
	// Formatters are slow to create, and few enough to keep.
	const formats = new Map<string, Intl.NumberFormat>();
	const format = (options: Intl.NumberFormatOptions): Intl.NumberFormat => {
		const key = JSON.stringify(options);
		let found = formats.get(key);
		if (!found) formats.set(key, (found = new Intl.NumberFormat(language, options)));
		return found;
	};
	const fixed = (digits: number): Intl.NumberFormatOptions => ({
		minimumFractionDigits: digits,
		maximumFractionDigits: digits
	});
	const plurals = new Intl.PluralRules(language);
	const lists = new Intl.ListFormat(language, { type: 'unit' });
	const times = new Intl.DateTimeFormat(language, { timeStyle: 'medium' });
	const moments = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
	const letter = (point: string): string => point.replaceAll('W', WEST[language]);

	const unitOptions = (unit: Unit): Intl.NumberFormatOptions =>
		'intl' in unit ? { style: 'unit', unit: unit.intl, unitDisplay: unit.display ?? 'short' } : {};
	const withWord = (text: string, unit: Unit): string =>
		'word' in unit ? `${text}${SPACE[language]}${words[unit.word]}` : text;

	/** A number alone, with exactly this many decimals. */
	const decimal = (value: number, digits = 0): string =>
		format(fixed(digits)).format(round(value, digits));
	/** A number alone, with no more decimals than it needs. */
	const plain = (value: number, most = 0): string =>
		format({ maximumFractionDigits: most }).format(round(value, most));

	const inUnit = (value: number, unit: Unit, options: Intl.NumberFormatOptions): string =>
		withWord(format({ ...unitOptions(unit), ...options }).format(value), unit);

	/**
	 * A quantity with its unit. Distances choose metres or kilometres, and
	 * their decimals, by their length; `most` shows up to that many decimals,
	 * for a parameter shown as finely as it can be set.
	 */
	const write = (kind: Kind, value: number, most?: number): string => {
		const { unit, digits } = KINDS[kind];
		if (most !== undefined)
			return inUnit(round(value, most), unit, { maximumFractionDigits: most });
		if (kind === 'distance') {
			if (value < 1) return inUnit(round(value * 1000, 0), { intl: 'meter' }, fixed(0));
			const decimals = value < 100 ? 1 : 0;
			return inUnit(round(value, decimals), unit, fixed(decimals));
		}
		return inUnit(round(value, digits), unit, fixed(digits));
	};

	/** From one value to another of a kind, or without one for bare numbers. */
	const range = (kind: Kind | undefined, from: number, to: number, most: number): string => {
		const [a, b] = [round(from, most), round(to, most)];
		const unit = kind && KINDS[kind].unit;
		const options = { maximumFractionDigits: most };
		if (a === b) return unit ? inUnit(a, unit, options) : plain(a, most);
		const text = format({ ...(unit ? unitOptions(unit) : {}), ...options }).formatRange(a, b);
		return unit ? withWord(text, unit) : text;
	};

	/** A kind's unit alone, to stand beside a field. */
	const unit = (kind: Kind): string => {
		const { unit: of } = KINDS[kind];
		if ('word' in of) return words[of.word];
		return format(unitOptions(of))
			.formatToParts(2)
			.filter((part) => part.type === 'unit' || part.type === 'percentSign')
			.map((part) => part.value)
			.join('')
			.trim();
	};

	const degrees = (value: number, digits: number): string =>
		inUnit(round(value, digits), KINDS.angle.unit, fixed(digits));
	const coordinate = (value: number, most: number, letters: string, exact: boolean): string => {
		const rounded = round(value, most);
		const size = exact ? degrees(Math.abs(rounded), most) : write('angle', Math.abs(rounded), most);
		return rounded === 0
			? size
			: `${size}${BEFORE_LETTER[language]}${letter(letters[rounded > 0 ? 0 : 1]!)}`;
	};

	return {
		write,
		range,
		unit,
		decimal,
		plain,
		/** A number as its field shows it: ungrouped, so that it is easy to edit. */
		field: (value: number, most: number): string =>
			format({ maximumFractionDigits: most, useGrouping: false }).format(round(value, most)),
		/** A latitude or a longitude, to at most a tenth of a degree. */
		latitude: (value: number): string => coordinate(value, 1, 'NS', false),
		longitude: (value: number): string => coordinate(value, 1, 'EW', false),
		/** A point on the map, to a hundredth of a degree. */
		place: (lon: number, lat: number): string =>
			`${coordinate(lat, 2, 'NS', true)} ${coordinate(lon, 2, 'EW', true)}`,
		/** A heading in degrees as one of the sixteen compass points. */
		compass: (heading: number): string => letter(COMPASS[Math.round(heading / 22.5) % 16]!),
		time: (date: Date): string => times.format(date),
		/** A day and the time on it. */
		moment: (date: Date): string => moments.format(date),
		list: (items: readonly string[]): string => lists.format(items),
		/** Numbers one after another: French keeps the comma for decimals. */
		series: (items: readonly string[]): string => items.join(language === 'fr' ? '\u00a0; ' : ', '),
		/** The form of a word that goes with a count: French says "0 île". */
		plural: (count: number, one: string, other: string): string =>
			plurals.select(count) === 'one' ? one : other,
		/**
		 * What was typed in a number field, or undefined when it is no number. In
		 * French a comma and a point are both decimal signs; in English a comma
		 * groups thousands, and only where thousands are.
		 */
		read: (text: string): number | undefined => {
			const typed = text.replace(/\s/g, '').replace('\u2212', '-');
			const plainNumber =
				language === 'fr'
					? typed.replace(',', '.')
					: /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(typed)
						? typed.replaceAll(',', '')
						: typed;
			return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(plainNumber) ? Number(plainNumber) : undefined;
		}
	};
}
