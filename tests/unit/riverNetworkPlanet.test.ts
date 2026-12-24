import { beforeAll, describe, expect, it } from 'vitest';
import type { World } from '../../src/lib/world/model/types.js';
import { lonScale } from '../../src/lib/world/model/types.js';
import { reachLines } from './helpers/riverMeetings.js';
import { expectSoundNetwork, generatePreset } from './helpers/riverNetwork.js';

describe('river network of a planet', () => {
	let world: World;
	beforeAll(async () => {
		world = await generatePreset('planet', 'bench-1');
	}, 120_000);

	it('meets only at nodes and runs downhill, across the antimeridian too', () => {
		expectSoundNetwork(world);
	}, 60_000);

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
