import { describe, expect, it } from 'vitest';
import { en } from '../../src/lib/i18n/en.js';
import { fr } from '../../src/lib/i18n/fr.js';
import { kindOf } from '../../src/lib/i18n/numbers.js';
import type { Kind } from '../../src/lib/i18n/numbers.js';
import { STEPS } from '../../src/lib/world/pipeline/registry.js';

/** Any space `Intl` may use, as a plain one. */
const plain = (text: string) => text.replace(/\s/g, ' ');
const inEnglish = (kind: Kind, value: number, most?: number) =>
	plain(en.numbers.write(kind, value, most));
const inFrench = (kind: Kind, value: number, most?: number) =>
	plain(fr.numbers.write(kind, value, most));

describe('writing quantities', () => {
	// The one place that fixes what `Intl` gives; other tests go by it.
	it.each([
		['elevation', -1234.4, '-1,234 m', '-1 234 m'],
		['distance', 0.25, '250 m', '250 m'],
		['distance', 12.345, '12.3 km', '12,3 km'],
		['distance', 12345, '12,345 km', '12 345 km'],
		['area', 1234567, '1,234,567 km²', '1 234 567 km²'],
		['temperature', 12.34, '12.3°C', '12,3 °C'],
		['temperatureDifference', 4, '4.0°C', '4,0 °C'],
		['lapseRate', 6.5, '6.5°C/km', '6,5 °C/km'],
		['rainfall', 1250, '1,250 mm/y', '1 250 mm/an'],
		['rainfallShift', -200, '-200 mm', '-200 mm'],
		['rainfallPerDistance', 300, '300 mm/km', '300 mm/km'],
		['dryingPerDistance', 0.35, '0.35 /km', '0,35 /km'],
		['flow', 12345.6, '12,346 m³/s', '12 346 m³/s'],
		['plateSpeed', 4.5, '4.5 cm/y', '4,5 cm/an'],
		['angle', 90, '90°', '90°'],
		['months', 7.5, '7.5 months', '7,5 mois'],
		['duration', 12.34, '12.3 ms', '12,3 ms'],
		['percent', 45, '45%', '45 %'],
		['cells', 1500, '1,500 cells', '1 500 cellules'],
		['catchment', 1.2, '1.2 deg²', '1,2 deg²'],
		['age', 60, '60 Myr', '60 Ma'],
		['heatExchange', 2.5, '2.5 W/m²/K', '2,5 W/m²/K'],
		['mapSlope', 3.25, '3.3 m/unit', '3,3 m/unité']
	] as const)('%s %d', (kind, value, english, french) => {
		expect(inEnglish(kind, value)).toBe(english);
		expect(inFrench(kind, value)).toBe(french);
	});

	it('shows a parameter as finely as it can be set, and no finer', () => {
		expect(inFrench('angle', 23.4, 1)).toBe('23,4°');
		expect(inFrench('angle', 23, 1)).toBe('23°');
	});

	it('never writes minus zero', () => {
		expect(inEnglish('elevation', -0.2)).toBe('0 m');
		expect(en.numbers.plain(-0.01, 1)).toBe('0');
	});

	it('writes ranges with one unit, and a range of nothing as one value', () => {
		expect(plain(en.numbers.range('temperature', -4, 18, 0))).toBe('-4 – 18°C');
		expect(plain(fr.numbers.range('temperature', -4, 18, 0))).toBe('-4 – 18 °C');
		expect(plain(en.numbers.range('cells', 0, 3, 1))).toMatch(/^0\s?–\s?3 cells$/);
		expect(plain(fr.numbers.range('temperature', 18, 18, 0))).toBe('18 °C');
	});

	it('gives the unit alone, to stand beside a field', () => {
		expect(en.numbers.unit('plateSpeed')).toBe('cm/y');
		expect(fr.numbers.unit('plateSpeed')).toBe('cm/an');
		expect(en.numbers.unit('temperature')).toBe('°C');
		expect(fr.numbers.unit('cells')).toBe('cellules');
		expect(en.numbers.unit('angle')).toBe('°');
	});

	it('uses the letters of each compass', () => {
		expect(plain(en.numbers.longitude(-12.3))).toBe('12.3°W');
		expect(plain(fr.numbers.longitude(-12.3))).toBe('12,3° O');
		expect(en.numbers.latitude(0)).toBe('0°');
		expect(plain(fr.numbers.place(-12.3, 45))).toBe('45,00° N 12,30° O');
		expect(en.numbers.compass(337.5)).toBe('NNW');
		expect(fr.numbers.compass(337.5)).toBe('NNO');
		expect(fr.numbers.compass(359)).toBe('N');
	});

	it('counts nothing as several in English and as one in French', () => {
		const of = (text: typeof en) => [0, 1, 2].map((n) => text.numbers.plural(n, 'one', 'more'));
		expect(of(en)).toEqual(['more', 'one', 'more']);
		expect(of(fr)).toEqual(['one', 'one', 'more']);
	});
});

describe('reading typed numbers', () => {
	it.each([
		['1,200', 1200, 1.2],
		['1 200,5', undefined, 1200.5],
		['1\u202f200', 1200, 1200],
		['23,4', undefined, 23.4],
		['23.4', 23.4, 23.4],
		['-4', -4, -4],
		['.5', 0.5, 0.5],
		['1,200.5', 1200.5, undefined],
		['abc', undefined, undefined],
		['', undefined, undefined],
		['-', undefined, undefined],
		['1e3', undefined, undefined]
	])('%j', (typed, english, french) => {
		expect(en.numbers.read(typed)).toBe(english);
		expect(fr.numbers.read(typed)).toBe(french);
	});

	it('reads back what a field shows', () => {
		for (const text of [en, fr]) {
			for (const value of [-12000, 0, 0.0167, 23.4]) {
				expect(text.numbers.read(text.numbers.field(value, 4))).toBe(value);
			}
		}
	});
});

describe('the kinds of the parameters', () => {
	it('tells a temperature from a difference', () => {
		const kinds: Record<string, Kind | undefined> = {};
		for (const step of STEPS) {
			for (const spec of step.paramSpecs) {
				if (spec.kind === 'number' && spec.unit === '°C') {
					kinds[`${step.id}.${spec.key}`] = kindOf(spec);
				}
			}
		}
		expect(kinds).toEqual({
			'climate.meanTemperature': 'temperature',
			'climate.temperatureNoise': 'temperatureDifference',
			'biomes.temperatureBias': 'temperatureDifference'
		});
	});
});
