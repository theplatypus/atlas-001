import { describe, expect, it } from 'vitest';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { findMeetings } from './helpers/riverMeetings.js';
import type { ReachLine } from './helpers/riverMeetings.js';

const reach = (id: string, from: string, to: string, ...line: Position[]): ReachLine => ({
	id,
	from,
	to,
	line
});
const pairs = (reaches: ReachLine[], turn = 0) =>
	findMeetings(reaches, 0.25, turn).map(({ a, b, crossing }) => [a, b, crossing]);

describe('finding where reaches meet', () => {
	it('finds two lines that cross', () => {
		const reaches = [
			reach('a', 'n1', 'n2', [0, 0], [2, 2]),
			reach('b', 'n3', 'n4', [0, 2], [2, 0])
		];
		expect(pairs(reaches)).toEqual([['a', 'b', true]]);
	});

	it('finds a line that ends on the middle of another', () => {
		const reaches = [
			reach('a', 'n1', 'n2', [0, 0], [2, 0]),
			reach('b', 'n3', 'n4', [1, 1], [1, 0])
		];
		expect(pairs(reaches)).toEqual([['a', 'b', false]]);
	});

	it('finds a stretch two lines share, even from a common node', () => {
		const reaches = [
			reach('a', 'n1', 'n2', [0, 0], [1, 0], [2, 0]),
			reach('b', 'n1', 'n3', [0, 0], [1, 0], [2, 1])
		];
		expect(pairs(reaches)).toEqual([['a', 'b', false]]);
	});

	it('finds a line that crosses itself', () => {
		const loop = reach('a', 'n1', 'n2', [0, 0], [2, 0], [2, 1], [1, 1], [1, -1]);
		expect(pairs([loop])).toEqual([['a', 'a', true]]);
	});

	it('leaves out nodes in common, and lines that only end at one place', () => {
		const reaches = [
			reach('a', 'n1', 'n2', [0, 0], [1, 0]),
			reach('b', 'n2', 'n3', [1, 0], [2, 1]),
			reach('c', 'n4', 'n2', [1, -1], [1, 0]),
			reach('d', 'n5', 'n6', [3, 1], [2, 1])
		];
		expect(pairs(reaches)).toEqual([]);
	});

	it('finds a crossing where one line runs past the antimeridian', () => {
		const reaches = [
			reach('a', 'n1', 'n2', [179, 0], [181, 1]),
			reach('b', 'n3', 'n4', [-179.5, 0], [-179.5, 2])
		];
		expect(pairs(reaches)).toEqual([]);
		expect(pairs(reaches, 360)).toEqual([['a', 'b', true]]);
	});
});
