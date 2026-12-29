import { beforeAll, describe, expect, it } from 'vitest';
import { geoJSONToTile } from '@maplibre/geojson-vt';
import { createWorld, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { FIELD_HEIGHT } from '../../src/lib/world/model/types.js';
import {
	DEFAULT_CONTOURS,
	linesNearPoles,
	stretchFeatures,
	traceContourLines
} from '../../src/lib/rendering/contours.js';
import type { ContourLines } from '../../src/lib/rendering/contours.js';
import { cutAtRims } from '../../src/lib/rendering/poles/capRim.js';
import { ContourStretches } from '../../src/lib/rendering/tiles/contourStretches.js';

const EXTENT = 8192;
const all = { extent: EXTENT, buffer: 128, shortest: 0 };
type Line = [number, number][];

/** Every segment that lies in the tile itself, with what it is drawn by. */
function segments(features: { properties: object; lines: Line[] }[]): string[] {
	const inside = ([x, y]: [number, number]) => x > 0 && x < EXTENT && y > 0 && y < EXTENT;
	return features
		.flatMap(({ properties, lines }) => {
			const { level, kind, index, aspect } = properties as Record<string, unknown>;
			return lines.flatMap((line) =>
				line.slice(1).flatMap((b, i) => {
					const a = line[i]!;
					return inside(a) && inside(b)
						? [`${level} ${kind} ${index} ${aspect} ${a.join()} ${b.join()}`]
						: [];
				})
			);
		})
		.sort();
}

describe('contour stretches', () => {
	let lines: ContourLines;
	let stretches: ContourStretches;
	beforeAll(async () => {
		const { extent } = WORLD_PRESETS.find((p) => p.id === 'planet')!;
		const world = createWorld({ seed: 'contours', extent });
		await runStale(world);
		lines = traceContourLines(world.fields.get(FIELD_HEIGHT)!, DEFAULT_CONTOURS);
		stretches = new ContourStretches(lines, true);
	});

	it('gives a tile the very lines MapLibre would cut from GeoJSON', () => {
		const shapes = cutAtRims(stretchFeatures(lines));
		let compared = 0;
		// The whole world, both edges of the antimeridian, both rims, and closer in.
		for (const [z, x, y] of [
			[0, 0, 0],
			[2, 0, 1],
			[2, 3, 1],
			[2, 1, 0],
			[2, 2, 3],
			[4, 0, 6],
			[4, 15, 6],
			[5, 13, 11]
		] as const) {
			const theirs = geoJSONToTile(shapes as never, z, x, y, {
				extent: EXTENT,
				buffer: 128,
				tolerance: 0,
				wrap: true,
				clip: true
			});
			const expected = segments(
				theirs.features.map((f) => ({
					properties: f.tags!,
					lines: f.geometry as unknown as Line[]
				}))
			);
			expect(segments(stretches.inTile(z, x, y, all)), `${z}/${x}/${y}`).toEqual(expected);
			compared += expected.length;
		}
		expect(compared).toBeGreaterThan(1000);
	});

	it('leaves out stretches too short to see', () => {
		const seen = (shortest: number) =>
			stretches
				.inTile(0, 0, 0, { ...all, shortest })
				.reduce((sum, { lines }) => sum + lines.length, 0);
		expect(seen(6)).toBeLessThan(seen(0));
		expect(seen(1e6)).toBe(0);
	});

	it('takes a few dozen bytes a stretch', () => {
		expect(stretches.count).toBeGreaterThan(1000);
		expect(stretches.bytes / stretches.count).toBeLessThan(80);
	});

	it('finds the lines the caps of the poles draw', () => {
		const near = linesNearPoles(lines, 10);
		const count = ({ levels }: ContourLines) => levels.reduce((n, l) => n + l.lines.length, 0);
		expect(count(near)).toBeLessThan(count(lines));
		for (const { lines: kept } of near.levels) {
			for (const line of kept) expect(line.some(([, lat]) => Math.abs(lat) > 80)).toBe(true);
		}
	});
});
