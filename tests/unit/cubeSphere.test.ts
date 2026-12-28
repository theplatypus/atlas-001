import { describe, expect, it } from 'vitest';
import {
	cubeSphereGrid,
	gridOf,
	newLocated,
	readBetween
} from '../../src/lib/world/fields/grid.js';
import { SIDES } from '../../src/lib/world/fields/directions.js';
import { KM_PER_DEGREE } from '../../src/lib/world/fields/lonLatGrid.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';
import { arcDistance } from '../../src/lib/world/model/types.js';

/** The planet's own size, and small ones whose every cell can be looked at. */
const PLANET = cubeSphereGrid(384);
const SMALL = [2, 3, 8, 48].map(cubeSphereGrid);
/** The sphere's surface, in the raster's square degrees of 111.32 km. */
const SPHERE_KM2 = 4 * Math.PI * ((180 / Math.PI) * KM_PER_DEGREE) ** 2;

/** An axis on no face's middle, side or corner. */
const AXIS = [0.48, -0.6, 0.64] as const;
const along = ([x, y, z]: readonly number[]) => x! * AXIS[0] + y! * AXIS[1] + z! * AXIS[2];
const vector = (lon: number, lat: number) => {
	const [l, p] = [(lon * Math.PI) / 180, (lat * Math.PI) / 180];
	return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)] as const;
};

describe.each([...SMALL, PLANET].map((g) => [g.size, g] as const))(
	'a cube-sphere of %i cells a side',
	(size, grid) => {
		it('covers the sphere with nearly equal cells', () => {
			let total = 0;
			let least = Infinity;
			let most = 0;
			for (let i = 0; i < grid.cellCount; i++) {
				const area = grid.areaKm2(i);
				total += area;
				least = Math.min(least, area);
				most = Math.max(most, area);
			}
			expect(grid.cellCount).toBe(6 * size * size);
			expect(Math.abs(total / SPHERE_KM2 - 1)).toBeLessThan(1e-6);
			expect(most / least).toBeLessThanOrEqual(1.42);
		});

		it('holds the centre of each cell in that cell', () => {
			const at: [number, number] = [0, 0];
			const dir: [number, number, number] = [0, 0, 0];
			let wrong = 0;
			for (let i = 0; i < grid.cellCount; i++) {
				grid.lonLatOf(i, at);
				if (grid.cellAt(at[0], at[1]) !== i) wrong++;
				if (grid.cellOf(...grid.directionOf(i, dir)) !== i) wrong++;
			}
			expect(wrong).toBe(0);
		});

		it('has mutual neighbours, one missing at each corner of the cube', () => {
			let oneWay = 0;
			let far = 0;
			let seven = 0;
			let fewer = 0;
			let uneven = 0;
			const a: [number, number] = [0, 0];
			const b: [number, number] = [0, 0];
			const sides = SIDES as readonly number[];
			for (let i = 0; i < grid.cellCount; i++) {
				let around = 0;
				const met: number[] = [];
				for (let d = 1; d <= 8; d++) {
					const j = grid.neighbour(i, d);
					if ((grid.onEdge(i) ? grid.edgeNeighbour(i, d) : i + grid.offsets[d]!) !== j) oneWay++;
					if (j < 0) continue;
					if (!met.includes(j)) around = met.push(j);
					let back = 0;
					for (let e = 1; e <= 8; e++) if (grid.neighbour(j, e) === i) back = e;
					if (!back) oneWay++;
					if (sides.includes(d) !== sides.includes(back)) oneWay++;
					if (Math.abs(grid.step(i, d) - grid.step(j, back)) > 1e-9) uneven++;
					if (size === 384 && !grid.onEdge(i) && i % 97) continue;
					grid.lonLatOf(i, a);
					grid.lonLatOf(j, b);
					const apart = arcDistance(a[0], a[1], b[0], b[1]);
					if (Math.abs(apart - grid.steps[9 * grid.stepClass(i) + d]!) > 1e-6) far++;
				}
				if (around === 7) seven++;
				else if (around !== 8) fewer++;
			}
			expect({ oneWay, uneven, far, fewer }).toEqual({
				oneWay: 0,
				uneven: 0,
				far: 0,
				// On faces of 2 cells some cells meet the same neighbour twice.
				fewer: size === 2 ? fewer : 0
			});
			expect(seven).toBe(24);
		});
	}
);

describe('reading between the cells of a cube-sphere', () => {
	const grid = PLANET;
	const dir: [number, number, number] = [0, 0, 0];
	const smooth = Float64Array.from({ length: grid.cellCount }, (_, i) =>
		along(grid.directionOf(i, dir))
	);
	const random = rngFromString('cube').next;
	const at = newLocated();

	it('gives a smooth function back anywhere, poles, sides and corners included', () => {
		const corner = Math.asin(1 / Math.sqrt(3)) * (180 / Math.PI);
		const places: [number, number][] = [
			[0, 90],
			[77, -90],
			[180, 60],
			[-180, 60]
		];
		for (let k = 0; k < 20_000; k++) {
			const near = k % 4;
			const jitter = () => (random() - 0.5) * 0.8;
			const quarter = 45 + 90 * Math.floor(random() * 4);
			if (near === 0) places.push([quarter + jitter(), (random() - 0.5) * 70]);
			else if (near === 1)
				places.push([quarter + jitter(), (random() < 0.5 ? -1 : 1) * corner + jitter()]);
			else places.push([random() * 360 - 180, (Math.asin(random() * 2 - 1) * 180) / Math.PI]);
		}
		let worst = 0;
		for (const [lon, lat] of places) {
			const read = readBetween(smooth, grid.locate(lon, lat, 'wrap', at));
			worst = Math.max(worst, Math.abs(read - along(vector(lon, lat))));
			for (const share of [at.tx, at.ty]) {
				expect(share).toBeGreaterThanOrEqual(0);
				expect(share).toBeLessThanOrEqual(1);
			}
		}
		// The function runs over 2; a cell is 0.004 of it.
		expect(worst).toBeLessThan(2 * 1e-3);
	});

	it('does not jump across a side or round a corner, however rough the field', () => {
		const rough = Float64Array.from({ length: grid.cellCount }, () => random());
		let worst = 0;
		for (let k = 0; k < 5000; k++) {
			// Round the corner at 45° E, whose three faces meet there, and along a side.
			const [x, y, z] = k % 2 ? [1, 1, 1] : [1, 1, random() * 2 - 1];
			const nudge = () => (random() - 0.5) * 0.004;
			const p = [x! + nudge(), y! + nudge(), z! + nudge()];
			const q = p.map((v) => v + (random() - 0.5) * 1e-7);
			const here = readBetween(rough, grid.locateDirection(p[0]!, p[1]!, p[2]!, at));
			const beside = readBetween(rough, grid.locateDirection(q[0]!, q[1]!, q[2]!, at));
			worst = Math.max(worst, Math.abs(here - beside));
		}
		expect(worst).toBeLessThan(1e-3);
	});
});

describe('the padded faces of a cube-sphere', () => {
	const grid = PLANET;
	const dir: [number, number, number] = [0, 0, 0];
	const smooth = Float64Array.from({ length: grid.cellCount }, (_, i) =>
		along(grid.directionOf(i, dir))
	);

	it.each([1, 2, 12, 30])('carry a smooth function on into a margin of %i', (margin) => {
		const quarter = Math.PI / 4;
		// Each face's frame, read off its middle, a point along its columns and one along its rows.
		let worst = 0;
		for (const panel of grid.panels(margin)) {
			const padded = grid.pad(smooth, panel, new Float64Array(panel.width * panel.height));
			const face = (row: number, col: number) =>
				grid.directionOf((panel.face * grid.size + row) * grid.size + col, [0, 0, 0]);
			const angle = (k: number) => ((k + 0.5) / grid.size) * 2 * quarter - quarter;
			const m = grid.size / 2;
			const [p, q, r, s] = [face(m, m), face(m - 1, m - 1), face(m, m - 1), face(m - 1, m)];
			const unit = (v: number[]) => v.map((x) => x / Math.hypot(...v));
			const n = unit(p.map((x, k) => x + q[k]!));
			const u = unit(s.map((x, k) => x - r[k]! + p[k]! - q[k]!));
			const v = unit(r.map((x, k) => x - s[k]! + p[k]! - q[k]!));
			for (let row = 0; row < panel.height; row++) {
				const b = Math.tan(angle(row - margin));
				for (let col = 0; col < panel.width; col++) {
					const a = Math.tan(angle(col - margin));
					const place = unit(n.map((x, k) => x + a * u[k]! + b * v[k]!));
					worst = Math.max(worst, Math.abs(padded[row * panel.width + col]! - along(place)));
				}
			}
		}
		expect(worst).toBeLessThan(2 * 1e-3);
	});

	it('give the faces back unchanged, and name only regions that are there', () => {
		const names = Float32Array.from({ length: grid.cellCount }, (_, i) => (i * 7919) % 1000);
		const back = new Float32Array(grid.cellCount);
		for (const panel of grid.panels(5)) {
			const padded = grid.pad(names, panel, undefined, 'nearest');
			expect(padded.every((v) => Number.isInteger(v))).toBe(true);
			grid.unpad(padded, panel, back);
		}
		expect(back).toEqual(names);
	});
});

describe('a cube-sphere from its spec', () => {
	it('is built once, and again from a copy sent to another thread', () => {
		expect(gridOf(structuredClone(PLANET.spec))).toBe(PLANET);
		expect(gridOf({ kind: 'cube', size: 96 })).not.toBe(PLANET);
		expect(() => cubeSphereGrid(1.5)).toThrow(/1\.5/);
	});
});
