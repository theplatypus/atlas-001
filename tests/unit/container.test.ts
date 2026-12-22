import { describe, expect, it } from 'vitest';
import {
	openContainer,
	packContainer,
	parseExact,
	shuffle4,
	stringifyExact,
	unshuffle4,
	type ChunkInput
} from '../../src/lib/world/serialization/container.js';
import {
	decodeGeometries,
	encodeGeometries
} from '../../src/lib/world/serialization/geometryCodec.js';
import type { Geometry } from '../../src/lib/world/geometry/geometry.js';

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + (i >> 3)) & 0xff);

const chunks = (): ChunkInput[] => [
	{ name: 'first', filter: 'none', bytes: bytes(5000) },
	{ name: 'second', filter: 'shuffle4', bytes: shuffle4(bytes(8000)), info: { width: 3 } },
	{ name: 'empty', filter: 'none', bytes: new Uint8Array(0) }
];

describe('shuffle4', () => {
	it('is undone by unshuffle4', () => {
		const original = bytes(4096);
		expect(shuffle4(original)).not.toEqual(original);
		expect(unshuffle4(shuffle4(original))).toEqual(original);
	});

	it('puts byte k of every value in plane k', () => {
		expect([...shuffle4(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8))]).toEqual([1, 5, 2, 6, 3, 7, 4, 8]);
	});
});

describe('exact JSON', () => {
	it('keeps the numbers plain JSON loses', () => {
		const value = { a: [-0, NaN, 0], b: { c: Infinity, d: -Infinity }, e: null, f: 'x' };
		expect(parseExact(stringifyExact(value))).toEqual(value);
		expect(Object.is((parseExact(stringifyExact([-0])) as number[])[0], -0)).toBe(true);
	});

	it('leaves other documents as plain JSON, a text naming the tag included', () => {
		const value = { a: 1.5, b: ['{"$num":"-0"}'], c: { d: true } };
		expect(stringifyExact(value)).toBe(JSON.stringify(value));
		expect(parseExact(stringifyExact(value))).toEqual(value);
	});
});

describe('container', () => {
	it('gives back the header and every chunk', async () => {
		const file = await packContainer({ hello: 'world', zero: -0 }, chunks());
		const container = await openContainer(file);
		expect(container.header).toEqual({ hello: 'world', zero: -0 });
		expect(container.chunks.map((c) => c.name)).toEqual(['first', 'second', 'empty']);
		expect(container.chunks[1]!.info).toEqual({ width: 3 });
		const [first, second, empty] = container.chunks;
		expect(await container.read(first!)).toEqual(bytes(5000));
		expect(await container.read(second!)).toEqual(bytes(8000));
		expect(await container.read(empty!)).toHaveLength(0);
	});

	it('reads a file that is a view into a larger buffer', async () => {
		const file = await packContainer({}, chunks());
		const buffer = new Uint8Array(file.length + 7);
		buffer.set(file, 7);
		const container = await openContainer(buffer.subarray(7));
		expect(await container.read(container.chunks[1]!)).toEqual(bytes(8000));
	});

	it('names the chunk that was cut short', async () => {
		const file = await packContainer({}, chunks().slice(0, 2));
		const container = await openContainer(file.slice(0, -10));
		await expect(container.read(container.chunks[0]!)).resolves.toHaveLength(5000);
		await expect(container.read(container.chunks[1]!)).rejects.toThrow(/chunk "second"/);
	});

	it('names the chunk with a changed byte, wherever it is', async () => {
		const file = await packContainer({}, chunks().slice(0, 2));
		const second = (await openContainer(file)).chunks[1]!;
		const start = file.length - second.length;
		// Past gzip's 10-byte header, some of whose bytes mean nothing.
		for (let at = start + 10; at < file.length; at += Math.ceil(second.length / 40)) {
			const damaged = file.slice();
			damaged[at]! ^= 0x10;
			const container = await openContainer(damaged);
			await expect(container.read(container.chunks[1]!), `byte ${at}`).rejects.toThrow(
				/chunk "second"/
			);
		}
	});

	it('names the header when that is damaged or missing', async () => {
		const file = await packContainer({ hello: 'world' }, chunks());
		const damaged = file.slice();
		damaged[40]! ^= 0xff;
		await expect(openContainer(damaged)).rejects.toThrow(/header/);
		await expect(openContainer(file.slice(0, 12))).rejects.toThrow(/header/);
		await expect(openContainer(file.slice(0, 60))).rejects.toThrow(/header/);
	});
});

describe('geometry codec', () => {
	it('gives back every type of geometry, -0 included', () => {
		const geometries: Record<string, Geometry> = {
			point: { type: 'Point', coordinates: [1, -0] },
			line: {
				type: 'LineString',
				coordinates: [
					[0.1, 0.2],
					[1e-300, -1e300]
				]
			},
			lines: { type: 'MultiLineString', coordinates: [[[1, 2]], [], [[3, 4]]] },
			polygon: {
				type: 'Polygon',
				coordinates: [
					[
						[0, 0],
						[1, 0],
						[1, 1],
						[0, 0]
					]
				]
			},
			polygons: { type: 'MultiPolygon', coordinates: [[[[5, 6]], [[7, 8]]], [], [[[9, 10]]]] },
			empty: { type: 'MultiPolygon', coordinates: [] }
		};
		const decoded = decodeGeometries(encodeGeometries(geometries));
		expect(decoded).toStrictEqual(geometries);
		expect(Object.keys(decoded)).toEqual(Object.keys(geometries));
	});
});
