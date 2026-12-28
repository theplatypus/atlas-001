import type { ParamSpec } from '$world/pipeline/step.js';
import type { Catalogue } from '$i18n/en.js';
import { kindOf } from '$i18n/numbers.js';

/** A number parameter's specification. */
export type NumberSpec = Extract<ParamSpec, { kind: 'number' }>;

/**
 * Whether two values of a parameter are the same setting. Numbers closer than
 * half a step are: a value that went through a slider, a text field or a JSON
 * round trip never reads as changed from its default.
 */
export function sameParamValue(spec: ParamSpec | undefined, a: unknown, b: unknown): boolean {
	if (spec?.kind === 'number' && typeof a === 'number' && typeof b === 'number') {
		return Math.abs(a - b) <= spec.step / 2;
	}
	return a === b;
}

/** Decimals of the step, so snapped values print as `0.35`, not `0.35000000000000003`. */
export function decimalsOf(step: number): number {
	const text = String(step);
	if (text.includes('e-')) return Number(text.split('e-')[1]);
	return text.includes('.') ? text.split('.')[1]!.length : 0;
}

/** A value inside the range, on the grid of steps counted from the minimum. */
export function clampToSpec(spec: NumberSpec, value: number): number {
	if (!Number.isFinite(value)) return spec.min;
	const clamped = Math.min(spec.max, Math.max(spec.min, value));
	const snapped = spec.min + Math.round((clamped - spec.min) / spec.step) * spec.step;
	const bounded = Math.min(spec.max, Math.max(spec.min, snapped));
	return Number(bounded.toFixed(decimalsOf(spec.step)));
}

/** Positions along a logarithmic slider's track. */
export const LOG_POSITIONS = 1000;

/**
 * The slider's own scale: for a linear range, the value itself; for a
 * logarithmic one, 0 to `LOG_POSITIONS`, laid out over `value + step` so that
 * a range starting at 0 still spreads geometrically.
 */
export function sliderRange(spec: NumberSpec): { min: number; max: number; step: number } {
	return spec.scale === 'log'
		? { min: 0, max: LOG_POSITIONS, step: 1 }
		: { min: spec.min, max: spec.max, step: spec.step };
}

/** Where a value sits on the slider. */
export function positionOf(spec: NumberSpec, value: number): number {
	if (spec.scale !== 'log') return value;
	const s = spec.step;
	const t = Math.log((value + s) / (spec.min + s)) / Math.log((spec.max + s) / (spec.min + s));
	return Math.round(Math.min(1, Math.max(0, t)) * LOG_POSITIONS);
}

/** The value a slider position stands for, snapped and clamped. */
export function valueAt(spec: NumberSpec, position: number): number {
	if (spec.scale !== 'log') return clampToSpec(spec, position);
	const s = spec.step;
	const t = Math.min(1, Math.max(0, position / LOG_POSITIONS));
	const raw = (spec.min + s) * Math.pow((spec.max + s) / (spec.min + s), t) - s;
	return clampToSpec(spec, raw);
}

/** A parameter's value in full, as a message names it. */
export function writeParamValue(
	text: Catalogue,
	id: string,
	spec: ParamSpec | undefined,
	value: unknown
): string {
	if (spec?.kind === 'number' && typeof value === 'number') {
		const kind = kindOf(spec);
		const digits = decimalsOf(spec.step);
		return kind ? text.numbers.write(kind, value, digits) : text.numbers.plain(value, digits);
	}
	if (spec?.kind === 'boolean') return value === true ? text.params.on : text.params.off;
	return text.world.params[id]?.options?.[String(value)] ?? String(value);
}
