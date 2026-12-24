import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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
const V2 = 'tests/unit/fixtures/planet-flat-regions.world';
const json = new JsonWorldSerializer();

const CUBE = { kind: 'cube', size: 4 };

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
		const file = await save({ grid: CUBE });
		await expect(worldSerializer.decode(file)).rejects.toThrow(/"height".*[Uu]nsupported.*"cube"/);
	});

	it('is refused when unknown, whatever the size', async () => {
		const file = await save({ grid: CUBE, width: 7 });
		await expect(worldSerializer.decode(file)).rejects.toThrow(/"height".*[Uu]nsupported.*"cube"/);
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
