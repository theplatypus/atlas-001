import { describe, expect, it } from 'vitest';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import {
	sampleBicubic,
	sampleBilinear,
	sampleBSpline
} from '../../src/lib/world/detail/bicubic.js';
import type { DetailField } from '../../src/lib/world/detail/index.js';

const SIZE = 48;
const grid = cubeSphereGrid(SIZE);
const RADIANS = Math.PI / 180;

function field(of: (x: number, y: number, z: number, i: number) => number): DetailField {
	const data = new Float32Array(grid.cellCount);
	const at: [number, number, number] = [0, 0, 0];
	for (let i = 0; i < data.length; i++) data[i] = of(...grid.directionOf(i, at), i);
	return { grid: grid.spec, data };
}
/** Rough ground: every cell its own height, as unlike the next as can be. */
const rough = field((_x, _y, _z, i) => Math.sin(i * 12.9898) * 500);
const lonLat = (x: number, y: number, z: number): Position => [
	Math.atan2(y, x) / RADIANS,
	Math.atan2(z, Math.hypot(x, y)) / RADIANS
];

describe('smooth reads on a cube-sphere', () => {
	it('give every stored value back at its cell, beside a face edge and at a corner too', () => {
		const at: Position = [0, 0];
		for (let i = 0; i < grid.cellCount; i++) {
			const [x, y] = grid.lonLatOf(i, at);
			expect(Math.abs(sampleBicubic(rough, x, y) - rough.data[i]!)).toBeLessThan(1e-3);
		}
	});

	it('have no step where two faces, three faces or the antimeridian meet', () => {
		// Lines across an edge, through a corner, along an edge, over a pole and
		// over the antimeridian, each from one direction to another.
		const lines: [number[], number[]][] = [
			[
				[1, 0.8, 0.31],
				[0.8, 1, 0.33]
			],
			[
				[1, 0.2, 0.9],
				[0.9, 0.25, 1]
			],
			[
				[1, 0.9, 0.93],
				[0.93, 1, 1]
			],
			[
				[1, 1, 0.95],
				[0.95, 1, 1]
			],
			[
				[1, 1.0001, 0.1],
				[1, 0.9999, 0.4]
			],
			[
				[0.1, 0.03, 1],
				[-0.1, -0.02, 1]
			],
			[
				[-1, 0.1, 0.3],
				[-1, -0.1, 0.32]
			]
		];
		for (const sample of [sampleBicubic, sampleBSpline, sampleBilinear]) {
			for (const [a, b] of lines) {
				const steps = 40_000;
				let before = NaN;
				let largest = 0;
				for (let k = 0; k <= steps; k++) {
					const [x, y, z] = a.map((v, c) => v + ((b[c]! - v) * k) / steps);
					const value = sample(rough, ...lonLat(x!, y!, z!));
					if (k > 0) largest = Math.max(largest, Math.abs(value - before));
					before = value;
				}
				// The ground falls at most about 3000 m a cell, and a step is under 1/500 of one.
				expect(largest).toBeLessThan(6);
			}
		}
	});

	it('follow a smooth field as closely at an edge and a corner as in the middle of a face', () => {
		const smooth = (x: number, y: number, z: number) =>
			100 * Math.sin(4 * x + 2 * y) * Math.cos(3 * z);
		const stored = field(smooth);
		const worst = (points: number[][]) =>
			Math.max(
				...points.map(([x, y, z]) => {
					const n = Math.hypot(x!, y!, z!);
					return Math.abs(
						sampleBicubic(stored, ...lonLat(x!, y!, z!)) - smooth(x! / n, y! / n, z! / n)
					);
				})
			);
		const around = (x: number, y: number, z: number) =>
			Array.from({ length: 400 }, (_, k) => [
				x + 0.03 * Math.sin(k * 1.7),
				y + 0.03 * Math.sin(k * 2.9),
				z + 0.03 * Math.sin(k * 4.3)
			]);
		expect(worst(around(1, 0.1, 0.2))).toBeLessThan(0.02);
		expect(worst(around(1, 1, 0.2))).toBeLessThan(0.15);
		expect(worst(around(1, 1, 1))).toBeLessThan(0.15);
	});
});

describe('a cube-sphere cell by cell past a face', () => {
	it('carries on into the next face, away from the side', () => {
		const at: Position = [0, 0];
		const place = (i: number) => {
			const [x, y] = grid.lonLatOf(i, at);
			return [
				Math.cos(y * RADIANS) * Math.cos(x * RADIANS),
				Math.cos(y * RADIANS) * Math.sin(x * RADIANS),
				Math.sin(y * RADIANS)
			];
		};
		for (let face = 0; face < 6; face++) {
			for (const [col, row, dc, dr] of [
				[0, 9, -1, 0],
				[SIZE - 1, 9, 1, 0],
				[30, 0, 0, -1],
				[30, SIZE - 1, 0, 1]
			] as const) {
				const own = place(grid.cellBeside(face, col, row));
				let before = 0;
				for (const k of [1, 2, 3]) {
					const p = place(grid.cellBeside(face, col + k * dc, row + k * dr));
					const away = Math.hypot(...p.map((v, c) => v - own[c]!)) / RADIANS / grid.cellSize;
					expect(away - before).toBeGreaterThan(0.6);
					expect(away - before).toBeLessThan(1.1);
					before = away;
				}
			}
			expect(grid.cellBeside(face, -1, -1)).toBe(-1);
		}
	});
});
