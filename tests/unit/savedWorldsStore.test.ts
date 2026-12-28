import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
	SavedWorlds,
	WHOLE_FILES_KEPT,
	WORLDS_KEPT
} from '../../src/lib/editor/storage/savedWorlds.js';
import type { WorldToSave } from '../../src/lib/editor/storage/savedWorlds.js';

const EXTENT = { minX: -30, minY: 10, maxX: 30, maxY: 50 };
const WHOLE = 1;
const RECIPE = 2;

/** A world whose files say which they are, and how many times it was saved. */
const world = (key: string, usedAt: number, seed = key, version = 0): WorldToSave => ({
	key,
	seed,
	extent: EXTENT,
	changedAt: usedAt,
	usedAt,
	file: Uint8Array.of(WHOLE, version),
	recipe: Uint8Array.of(RECIPE, version)
});

function storage(): SavedWorlds {
	const factory = new IDBFactory();
	return new SavedWorlds(() => factory);
}

describe('saved worlds', () => {
	it('keeps the latest ten of twelve, and whole files for the latest two', async () => {
		const saved = storage();
		for (let i = 1; i <= 12; i++) await saved.put(world(`w${i}`, i));
		const keys = (await saved.list()).map((w) => w.key);
		expect(keys).toEqual(Array.from({ length: WORLDS_KEPT }, (_, i) => `w${12 - i}`));
		for (const [i, key] of keys.entries()) {
			expect((await saved.read(key))[0], key).toBe(i < WHOLE_FILES_KEPT ? WHOLE : RECIPE);
		}
		await expect(saved.read('w2')).rejects.toThrow('no longer saved');
	});

	it('keeps two worlds of one seed apart, and saves each over itself', async () => {
		const saved = storage();
		await saved.put(world('a', 1, 'same'));
		await saved.put(world('b', 2, 'same'));
		const list = await saved.put(world('a', 3, 'same', 7));
		expect(list.map(({ key, seed }) => [key, seed])).toEqual([
			['a', 'same'],
			['b', 'same']
		]);
		expect([...(await saved.read('a'))]).toEqual([WHOLE, 7]);
		expect([...(await saved.read('b'))]).toEqual([WHOLE, 0]);
	});

	it('makes a world opened again the latest, without saying it changed', async () => {
		const saved = storage();
		for (let i = 1; i <= 3; i++) await saved.put(world(`w${i}`, i));
		const list = await saved.touch('w2', 4);
		expect(list.map((w) => w.key)).toEqual(['w2', 'w3', 'w1']);
		expect(list[0]!.changedAt).toBe(2);
		// So it is whole after the next save, for the way back to it.
		await saved.put(world('w4', 5));
		expect((await saved.read('w2'))[0]).toBe(WHOLE);
		expect((await saved.read('w3'))[0]).toBe(RECIPE);
	});

	it('forgets a world that is removed', async () => {
		const saved = storage();
		await saved.put(world('a', 1));
		await saved.put(world('b', 2));
		expect((await saved.remove('b')).map((w) => w.key)).toEqual(['a']);
		await expect(saved.read('b')).rejects.toThrow('no longer saved');
	});

	it('rejects when the browser has no storage, and works once it has', async () => {
		let factory: IDBFactory | null = null;
		const saved = new SavedWorlds(() => {
			if (!factory) throw new Error('storage is turned off');
			return factory;
		});
		await expect(saved.open()).rejects.toThrow('turned off');
		factory = new IDBFactory();
		await saved.put(world('a', 1));
		expect(await saved.list()).toHaveLength(1);
	});
});
