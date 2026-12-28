import { beforeAll, describe, expect, it } from 'vitest';
import { FIELD_LAND_MASK } from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { lonScale } from '../../src/lib/world/model/types.js';
import { CubeSphereGrid } from '../../src/lib/world/fields/cubeSphere.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { groundGap, placeOf, reachLines, riverMeetings } from './helpers/riverMeetings.js';
import { expectSoundNetwork, generatePreset, riversOf } from './helpers/riverNetwork.js';

describe('river network of a planet', () => {
	let world: World;
	beforeAll(async () => {
		world = await generatePreset('planet', 'bench-1');
	});

	it('meets only at nodes and runs downhill, across the antimeridian too', () => {
		expectSoundNetwork(world);
	});

	it('bends no more sharply near the poles than near the equator, whichever way it runs', () => {
		/** Mean turn at a vertex, in degrees on the ground, of long reaches running one way. */
		const meanTurn = (from: number, to: number, east: boolean) => {
			let turns = 0;
			let vertices = 0;
			for (const { line } of reachLines(world)) {
				const latitude = line[line.length >> 1]![1];
				if (Math.abs(latitude) < from || Math.abs(latitude) >= to) continue;
				const scale = lonScale(latitude);
				const across = Math.abs(line.at(-1)![0] - line[0]![0]) * scale;
				const up = Math.abs(line.at(-1)![1] - line[0]![1]);
				if (Math.hypot(across, up) < 0.7) continue;
				if (east ? across < 2 * up : up < 2 * across) continue;
				const headings = line
					.slice(1)
					.map(([x, y], i) => Math.atan2(y - line[i]![1], (x - line[i]![0]) * scale));
				for (let i = 1; i < headings.length; i++) {
					const turn = Math.abs(headings[i]! - headings[i - 1]!);
					turns += (Math.min(turn, 2 * Math.PI - turn) * 180) / Math.PI;
					vertices++;
				}
			}
			expect(vertices).toBeGreaterThan(300);
			return turns / vertices;
		};
		for (const east of [true, false]) {
			const equator = meanTurn(0, 30, east);
			// In plain degrees, those running east past 70° turned by 5 times as much.
			expect(meanTurn(70, 85, east)).toBeLessThan(2 * equator);
			expect(meanTurn(70, 85, east)).toBeGreaterThan(0.5 * equator);
		}
	});
});

// One with land over its south pole, and rivers across it.
describe('rivers over the whole of a planet', () => {
	let world: World;
	let grid: CubeSphereGrid;
	beforeAll(async () => {
		world = await generatePreset('planet', 'bench-3');
		grid = world.fields.require(FIELD_LAND_MASK).grid as CubeSphereGrid;
	});

	it('is sound, over a pole too', () => {
		expectSoundNetwork(world);
	});

	it('runs over the edges between faces as one line', () => {
		const rivers = riversOf(world);
		const faceAt = ([x, y]: Position) =>
			Math.floor(grid.cellAt(x, Math.max(-90, Math.min(90, y))) / grid.columns ** 2);
		let over = 0;
		let overDateLine = 0;
		for (const { id, from, to, line } of reachLines(world)) {
			for (let i = 1; i < line.length; i++) {
				const [a, b] = [line[i - 1]!, line[i]!];
				const step = groundGap(a, b);
				expect(step, id).toBeLessThanOrEqual(1.4 * grid.cellSize);
				// Its longitude jumps nowhere but at a pole itself.
				if (Math.abs(a[1]) === 90 && Math.abs(b[1]) === 90) continue;
				expect(Math.abs(b[0] - a[0]), id).toBeLessThanOrEqual(180);
			}
			if (new Set(line.map(faceAt)).size > 1) over++;
			if (line.some(([x]) => x > 180) || line.some(([x]) => x < -180)) overDateLine++;
			// It starts and ends at its nodes.
			for (const [node, end] of [
				[from, line[0]!],
				[to, line.at(-1)!]
			] as const) {
				const { x, y } = rivers.getNodeAttributes(node);
				expect(groundGap([x, y], end), id).toBeLessThan(1e-4);
			}
		}
		expect(over).toBeGreaterThan(20);
		expect(overDateLine).toBeGreaterThan(5);
	});

	it('ends in the sea, a lake or dry ground, never at an edge of the world', () => {
		riversOf(world).forEachNode((id, { kind, into }) => {
			if (kind === 'mouth') expect(['sea', 'lake'], id).toContain(into);
			else expect(into, id).toBeUndefined();
		});
	});

	it('crosses no other river near a pole', () => {
		const polar = reachLines(world).filter(({ line }) => line.some(([, y]) => Math.abs(y) > 75));
		expect(polar.length).toBeGreaterThan(100);
		const names = new Set(polar.map(({ id }) => id));
		expect(riverMeetings(world).filter(({ a, b }) => names.has(a) || names.has(b))).toEqual([]);
		// Up to the pole itself.
		expect(Math.min(...polar.flatMap(({ line }) => line.map(([, y]) => y)))).toBeLessThan(-89);
	});
});

/** The angles on the ground, in degrees, at which side branches leave a planet's deltas, by latitude. */
function deltaAngles(world: World): { latitude: number; angle: number }[] {
	const rivers = riversOf(world);
	const lines = new Map(reachLines(world).map(({ id, line }) => [id, line]));
	const cell = world.fields.require(FIELD_LAND_MASK).grid.cellSize;
	/** The way a line has gone two cells from where it starts. */
	const heading = (line: Position[]): number[] => {
		const [a, ...rest] = line.map(placeOf);
		const at =
			rest.find((p) => Math.hypot(...p.map((v, k) => v - a![k]!)) > 2 * cell) ?? rest.at(-1)!;
		return at.map((v, k) => v - a![k]!);
	};
	const found: { latitude: number; angle: number }[] = [];
	rivers.forEachNode((node, { kind, y }) => {
		if (kind !== 'delta') return;
		const branches = rivers.outEdges(node);
		const side = branches.filter((id) => /_d\d+$/.test(rivers.target(id)));
		const main = branches.find((id) => !side.includes(id));
		if (!main) return;
		const way = heading(lines.get(main)!);
		for (const id of side) {
			const other = heading(lines.get(id)!);
			const dot = way.reduce((sum, v, k) => sum + v * other[k]!, 0);
			const angle = Math.acos(dot / (Math.hypot(...way) * Math.hypot(...other)));
			found.push({ latitude: Math.abs(y), angle: (angle * 180) / Math.PI });
		}
	});
	return found;
}

describe('deltas of a planet', () => {
	it('spread as widely near the poles as elsewhere', async () => {
		const angles: ReturnType<typeof deltaAngles> = [];
		for (const seed of ['bench-1', 'bench-3']) {
			angles.push(...deltaAngles(await generatePreset('planet', seed)));
		}
		const low = angles.filter((a) => a.latitude < 45).map((a) => a.angle);
		const high = angles.filter((a) => a.latitude > 65).map((a) => a.angle);
		expect(low.length).toBeGreaterThan(20);
		expect(high.length).toBeGreaterThan(5);
		for (const angle of high) {
			expect(angle).toBeGreaterThan(0.8 * Math.min(...low));
			expect(angle).toBeLessThan(1.2 * Math.max(...low));
		}
	});
});
