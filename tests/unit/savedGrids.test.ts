import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contentHashes } from '../../src/lib/world/bench/contentHashes.js';
import { CubeSphereGrid } from '../../src/lib/world/fields/cubeSphere.js';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';
import { createWorld } from '../../src/lib/world/model/world.js';
import { openContainer, packContainer } from '../../src/lib/world/serialization/container.js';
import type { ChunkInput } from '../../src/lib/world/serialization/container.js';
import {
	JsonWorldSerializer,
	worldSerializer
} from '../../src/lib/world/serialization/serializer.js';
import { hashesOf } from './worldHashes.js';

const V1 = 'tests/unit/fixtures/world-v1-region.world.json';
const V2 = 'tests/unit/fixtures/region-before-grids.world';
const json = new JsonWorldSerializer();

const HEXAGONS = { kind: 'hexagons', size: 4 };

/** A world of one 3 by 2 field, saved in each format with `info` changed on the way. */
function smallWorld() {
	const world = createWorld({ seed: 'grids' });
	const { extent } = world.metadata;
	const data = Float32Array.of(1, 2, 3, 4, 5, 6);
	world.fields.set('height', new ScalarField({ width: 3, height: 2, extent, data }));
	return world;
}

function asJson(info: object): Uint8Array<ArrayBuffer> {
	const doc = json.serialize(smallWorld());
	Object.assign(doc.fields['height']!, info);
	return new TextEncoder().encode(JSON.stringify(doc));
}

async function asBinary(info: object): Promise<Uint8Array<ArrayBuffer>> {
	const { header, chunks, read } = await openContainer(await worldSerializer.encode(smallWorld()));
	const inputs: ChunkInput[] = [];
	for (const chunk of chunks) {
		const bytes = await read(chunk);
		const changed = chunk.name === 'field:height' ? { ...chunk.info, ...info } : chunk.info;
		inputs.push({ name: chunk.name, filter: 'none', bytes, info: changed });
	}
	return packContainer(header, inputs);
}

/** What a binary file says of each field. */
async function infosOf(file: Uint8Array): Promise<(object | undefined)[]> {
	const { chunks } = await openContainer(file);
	return chunks.filter((c) => c.name.startsWith('field:')).map((c) => c.info);
}

describe.each([
	['version 1', async (info: object) => asJson(info)],
	['version 2', asBinary]
])('the grid of a saved field, in %s', (_name, save) => {
	it('is the longitude-latitude raster where none is named', async () => {
		const { world } = await worldSerializer.decode(await save({}));
		const { grid } = world.fields.require('height');
		expect(grid.spec).toEqual({
			kind: 'lonlat',
			width: 3,
			height: 2,
			extent: world.metadata.extent
		});
	});

	it('is refused by name when this build does not know it', async () => {
		const file = await save({ grid: HEXAGONS });
		await expect(worldSerializer.decode(file)).rejects.toThrow(
			/"height".*[Uu]nsupported.*"hexagons"/
		);
	});

	it('is refused when unknown, whatever the size', async () => {
		const file = await save({ grid: HEXAGONS, width: 7 });
		await expect(worldSerializer.decode(file)).rejects.toThrow(
			/"height".*[Uu]nsupported.*"hexagons"/
		);
	});

	it('must fit the number of values', async () => {
		const file = await save({ width: 4 });
		await expect(worldSerializer.decode(file)).rejects.toThrow(/"height".*longitude-latitude/);
	});

	it('must be of the size of the field', async () => {
		const { extent } = createWorld({ seed: 'grids' }).metadata;
		const file = await save({ grid: { kind: 'lonlat', width: 2, height: 3, extent } });
		await expect(worldSerializer.decode(file)).rejects.toThrow(/"height".*2x3 grid/);
	});
});

describe('a planet on the cube-sphere', () => {
	/** Values that take every bit of a float, on a cube-sphere and on a raster beside it. */
	function planet() {
		const world = createWorld({
			seed: 'cube',
			extent: { minX: -180, minY: -90, maxX: 180, maxY: 90 }
		});
		const { extent } = world.metadata;
		const cube = cubeSphereGrid(12);
		const data = Float32Array.from({ length: cube.cellCount }, (_, i) => Math.sin(i) * 9000);
		world.fields.set(
			'height',
			new ScalarField({ width: cube.columns, height: cube.rows, extent, grid: cube.spec, data })
		);
		world.fields.set('biomes', new ScalarField({ width: 8, height: 4, extent }));
		return world;
	}

	it.each([
		[
			'version 1',
			async () => json.deserialize(JSON.parse(JSON.stringify(json.serialize(planet()))))
		],
		[
			'version 2',
			async () => (await worldSerializer.decode(await worldSerializer.encode(planet()))).world
		]
	])('keeps its grid, every value and every hash, in %s', async (_name, reload) => {
		const before = planet();
		const after = await reload();
		const field = after.fields.require('height');
		expect(field.grid).toBeInstanceOf(CubeSphereGrid);
		expect(field.grid.spec).toEqual({ kind: 'cube', size: 12 });
		expect(field.data).toEqual(before.fields.require('height').data);
		expect(after.fields.require('biomes').grid.spec.kind).toBe('lonlat');
		expect(contentHashes(after)).toEqual(contentHashes(before));
	});

	it('is named in the file, so an earlier build refuses it by name', async () => {
		const infos = await infosOf(await worldSerializer.encode(planet()));
		expect(infos.filter((info) => 'grid' in info!)).toEqual([
			expect.objectContaining({ grid: { kind: 'cube', size: 12 } })
		]);
	});

	it("is refused when its size is not the field's", async () => {
		const file = await asBinary({ grid: { kind: 'cube', size: 4 } });
		await expect(worldSerializer.decode(file)).rejects.toThrow(/"height".*"cube".*4x24 grid/);
	});
});

describe('files from before grids had names', () => {
	it.each([V1, V2])('load as before, and name none when saved again: %s', async (path) => {
		const { world } = await worldSerializer.decode(new Uint8Array(readFileSync(path)));
		expect(world.fields.ids().length).toBeGreaterThan(0);
		const file = await worldSerializer.encode(world);
		for (const info of await infosOf(file)) {
			expect(Object.keys(info!)).toEqual(['width', 'height', 'extent']);
		}
		for (const field of Object.values(json.serialize(world).fields)) {
			expect(Object.keys(field)).toEqual(['width', 'height', 'extent', 'data']);
		}
		expect(hashesOf((await worldSerializer.decode(file)).world)).toEqual(hashesOf(world));
	});
});
