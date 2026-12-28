import { describe, expect, it } from 'vitest';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { flatGround } from '../../src/lib/world/generation/rivers/ground.js';
import { joinStems } from '../../src/lib/world/generation/rivers/joinStems.js';
import type { Stem } from '../../src/lib/world/generation/rivers/joinStems.js';
import { splitStems } from '../../src/lib/world/generation/rivers/splitStems.js';
import type { StemCourse } from '../../src/lib/world/generation/rivers/splitStems.js';
import { findMeetings } from './helpers/riverMeetings.js';

/**
 * Small networks on a grid of cells one unit wide. Every point of a line is
 * also a cell, numbered in the order given, so a stem's course is its line.
 */
interface River {
	key: string;
	line: Position[];
	/** Nodes it runs through, by point. */
	nodes?: Record<string, number>;
	end: string;
	/** The node its water is counted at, when it has a mouth of its own. */
	routed?: string;
	flow: number;
	/** The river's own water at each point, joining rivers included. */
	water: number[];
	height: number[];
}

function network(rivers: River[], span = 0) {
	const stems: Stem[] = rivers.map(({ key, line, nodes, end, routed, flow }) => ({
		key,
		line,
		marks: Object.entries(nodes ?? {}).map(([node, at]) => ({ node, at })),
		end,
		routed,
		flow
	}));
	const joined = joinStems(stems, 1, flatGround(span), (line, end) => [...line.slice(0, -1), end]);
	const water: number[] = [];
	const height: number[] = [];
	const courses: StemCourse[] = rivers.map((river) => {
		const cells = river.line.map((_p, i) => water.length + i);
		water.push(...river.water);
		height.push(...river.height);
		return {
			path: river.line,
			cells,
			own: river.line.map(() => true),
			joints: Object.values(river.nodes ?? {})
		};
	});
	const split = splitStems(
		stems,
		joined,
		courses,
		{ height, accumulation: water, discharge: water },
		new Map(),
		(k) => stems[k]!.key,
		1,
		flatGround(span)
	);
	const nodes = new Map(split.nodes.map((n) => [n.id, n]));
	const reaches = split.reaches.map((r) => ({ id: `${r.from}>${r.to}`, ...r }));
	expect(findMeetings(reaches, 1, span)).toEqual([]);
	for (const { from, to } of reaches) {
		expect(nodes.get(to)!.elevation).toBeLessThanOrEqual(nodes.get(from)!.elevation);
	}
	return { joined, nodes, reaches, ids: reaches.map((r) => r.id).sort() };
}

/** A river due east along y = 0, from 0 to 10, with 100 units of its own water. */
const trunk = (nodes: Record<string, number>, water: number[]): River => ({
	key: 'big',
	line: Array.from({ length: 11 }, (_v, x): Position => [x, 0]),
	nodes,
	end: 'sea',
	flow: 1000,
	water,
	height: Array.from({ length: 11 }, (_v, x) => 100 - 10 * x)
});
const steps = (at: number, more: number) =>
	Array.from({ length: 11 }, (_v, x) => 100 + (x >= at ? more : 0));

describe('joining rivers where they first meet', () => {
	it('leaves rivers that meet only at their confluence exactly as they were', () => {
		const side: River = {
			key: 'side',
			line: [
				[2, 3],
				[4, 1.5],
				[6, 0]
			],
			end: 'join',
			flow: 5,
			water: [1, 5, 105],
			height: [90, 80, 40]
		};
		const { joined, nodes, ids } = network([trunk({ join: 6 }, steps(6, 5)), side]);
		expect(ids).toEqual(['big>join', 'join>sea', 'side>join']);
		expect(joined.stems[1]!.line).toEqual(side.line);
		expect(nodes.get('join')).toMatchObject({ x: 6, y: 0, elevation: 40, discharge: 105 });
	});

	it('moves the confluence of two rivers up to where their lines cross', () => {
		const side: River = {
			key: 'side',
			line: [
				[1, 2],
				[5, -2],
				[8, 0]
			],
			end: 'join',
			flow: 5,
			water: [1, 5, 105],
			height: [90, 65, 20]
		};
		const { nodes, ids } = network([trunk({ join: 8 }, steps(8, 5)), side]);
		// Same node, new place; the water between the two places counts it already.
		expect(ids).toEqual(['big>join', 'join>sea', 'side>join']);
		const join = nodes.get('join')!;
		expect([join.x, join.y]).toEqual([3, 0]);
		expect(join.discharge).toBeCloseTo(101);
		expect(nodes.get('sea')!.discharge).toBe(105);
	});

	it('gives each of three rivers at one node its own meeting place', () => {
		const side = (key: string, x: number, flow: number): River => ({
			key,
			line: [
				[x, 2],
				[x, -1],
				[8, 0]
			],
			end: 'join',
			flow,
			water: [flow, flow, 113],
			height: [90, 85, 20]
		});
		const { nodes, ids } = network([
			trunk({ join: 8 }, steps(8, 13)),
			side('one', 3, 8),
			side('two', 5, 5)
		]);
		// The lowest keeps the node.
		expect(ids).toEqual(['big>join_c1', 'join>sea', 'join_c1>join', 'one>join_c1', 'two>join']);
		expect(nodes.get('join_c1')!.x).toBe(3);
		expect(nodes.get('join')!.x).toBe(5);
		expect(nodes.get('join_c1')!.discharge).toBeCloseTo(108);
		expect(nodes.get('join')!.discharge).toBeCloseTo(113);
	});

	it('ends a river on the reach below its confluence if it meets that first', () => {
		const side: River = {
			key: 'side',
			line: [
				[9, 3],
				[7, -1],
				[3, 0]
			],
			end: 'join',
			flow: 5,
			water: [5, 5, 105],
			height: [90, 50, 70]
		};
		const { nodes, ids } = network([trunk({ join: 3 }, steps(3, 5)), side]);
		expect(ids).toEqual(['big>join', 'join>sea', 'side>join']);
		expect(nodes.get('join')!.x).toBeCloseTo(7.5);
		// Only from there on is its water in the river.
		expect(nodes.get('join')!.discharge).toBeCloseTo(105);
	});

	it('cuts a loop out of a river, and keeps the node on it', () => {
		const looped: River = {
			key: 'big',
			line: [
				[0, 0],
				[4, 0],
				[4, 2],
				[2, 2],
				[2, -2],
				[8, -2]
			],
			nodes: { join: 3 },
			end: 'sea',
			flow: 1000,
			water: [100, 100, 100, 105, 105, 105],
			height: [60, 50, 40, 30, 20, 10]
		};
		const side: River = {
			key: 'side',
			line: [
				[2, 5],
				[2, 2]
			],
			end: 'join',
			flow: 5,
			water: [5, 105],
			height: [90, 30]
		};
		const { joined, nodes, ids } = network([looped, side]);
		expect(joined.stems[0]!.line).toEqual([
			[0, 0],
			[2, 0],
			[2, -2],
			[8, -2]
		]);
		expect(ids).toEqual(['big>join', 'join>sea', 'side>join']);
		expect([nodes.get('join')!.x, nodes.get('join')!.y]).toEqual([2, 0]);
	});

	it('ends the smaller of two rivers that cross but never join on the bigger', () => {
		const other: River = {
			key: 'other',
			line: [
				[5, 3],
				[5, -3]
			],
			end: 'mouth',
			flow: 20,
			water: [18, 20],
			height: [45, 0]
		};
		const { nodes, ids } = network([trunk({}, steps(11, 0)), other]);
		expect(ids).toEqual(['big>mouth_c1', 'mouth_c1>sea', 'other>mouth_c1']);
		expect(nodes.has('mouth')).toBe(false);
		// Its water goes on down the river it joined, which is no higher than its source.
		expect(nodes.get('sea')!.discharge).toBeGreaterThan(110);
		expect(nodes.get('mouth_c1')!.elevation).toBe(45);
	});

	it('leaves alone two rivers that end at one shore, or a lake another leaves', () => {
		const other = (key: string, line: Position[]): River => ({
			key,
			line,
			end: `${key}_end`,
			flow: 20,
			water: [20, 20],
			height: [120, 0]
		});
		const shore = other('shore', [
			[8, 4],
			[10, 0]
		]);
		const lake = other('lake', [
			[-3, 4],
			[0, 0]
		]);
		const { ids } = network([trunk({}, steps(11, 0)), shore, lake]);
		expect(ids).toEqual(['big>sea', 'lake>lake_end', 'shore>shore_end']);
	});

	it('shares one confluence between rivers joining all but at one place', () => {
		const side = (key: string, x: number, flow: number): River => ({
			key,
			line: [
				[x, 2],
				[x, -1],
				[8, 0]
			],
			end: 'join',
			flow,
			water: [flow, flow, 113],
			height: [90, 85, 20]
		});
		const { ids } = network([
			trunk({ join: 8 }, steps(8, 13)),
			side('one', 3, 8),
			side('two', 3.03, 5)
		]);
		expect(ids).toEqual(['big>join', 'join>sea', 'one>join', 'two>join']);
	});

	it('takes a river that starts on a bigger one, all but along it, for part of it', () => {
		// The two only cross where a segment of each ends, a cell on.
		const beside: River = {
			key: 'beside',
			line: [
				[4.5, 0.005],
				[5, 0],
				[6, -1]
			],
			end: 'elsewhere',
			flow: 10,
			water: [10, 10, 10],
			height: [55, 50, 40]
		};
		const { joined, ids } = network([trunk({}, steps(11, 0)), beside]);
		expect(joined.stems[1]!.line).toEqual([]);
		expect(ids).toEqual(['big>sea']);
	});

	it('keeps the water of a river that is all in one place on the one it joins', () => {
		const point: River = {
			key: 'point',
			line: [[5, 0]],
			end: 'n',
			flow: 10,
			water: [10],
			height: [60]
		};
		const { joined, nodes, ids } = network([
			trunk(
				{ n: 5 },
				steps(11, 0).map((w, x) => (x < 5 ? w : w + 10))
			),
			point
		]);
		expect(joined.stems[1]!.on?.stem).toBe(0);
		expect(ids).not.toContain('point>n');
		expect(nodes.get('sea')!.discharge).toBe(110);
	});

	it('takes the water of a river with its own mouth off the one it was to join', () => {
		const apart: River = {
			key: 'apart',
			line: [
				[5, 3],
				[6, 3],
				[7, 3]
			],
			end: 'own',
			routed: 'n',
			flow: 10,
			water: [10, 10, 10],
			height: [60, 50, 40]
		};
		const { nodes, ids } = network([
			trunk(
				{ n: 5 },
				steps(11, 0).map((w, x) => (x < 5 ? w : w + 10))
			),
			apart
		]);
		expect(ids).toEqual(['apart>own', 'big>sea']);
		expect(nodes.get('own')!.discharge).toBe(10);
		expect(nodes.get('sea')!.discharge).toBe(100);
	});

	it('joins across the antimeridian', () => {
		const big = trunk({}, steps(11, 0));
		big.line = big.line.map(([x, y]) => [x + 175, y]);
		const other: River = {
			key: 'other',
			line: [
				[-178, 3],
				[-178, -3]
			],
			end: 'mouth',
			flow: 20,
			water: [18, 20],
			height: [45, 0]
		};
		const { ids } = network([big, other], 360);
		expect(ids).toEqual(['big>mouth_c1', 'mouth_c1>sea', 'other>mouth_c1']);
	});
});
