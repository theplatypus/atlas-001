import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { SavedWorlds } from '../../src/lib/editor/storage/savedWorlds.js';
import { WorldKeeper } from '../../src/lib/editor/storage/worldKeeper.svelte.js';
import type { SaveProblem } from '../../src/lib/editor/storage/worldKeeper.svelte.js';
import type { WorldFiles } from '../../src/lib/editor/storage/encodeAtOnce.js';
import { Graph } from '../../src/lib/world/graph/graphStore.js';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import { GRAPH_CONTROL_POINTS } from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';

const until = (condition: () => boolean) =>
	vi.waitUntil(condition, { timeout: 10_000, interval: 5 });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The number of edits a saved file holds, which is all the files here say. */
const editsIn = (bytes: Uint8Array): number => bytes[0]!;

/** A tab: a keeper whose encoding waits while `gate` is set. */
async function tab(factory: IDBFactory | null) {
	const problems: SaveProblem[] = [];
	const encoded: number[] = [];
	const state = { gate: null as Promise<void> | null };
	const encode = async (world: World): Promise<WorldFiles> => {
		const files = Uint8Array.of(world.edits.length);
		encoded.push(world.edits.length);
		await state.gate;
		return { file: files, recipe: files };
	};
	const keeper = new WorldKeeper(encode, (problem) => problems.push(problem));
	keeper.replace(createWorld({ seed: 'none' }));
	await keeper.start(
		new SavedWorlds(() => {
			if (!factory) throw new Error('storage is turned off');
			return factory;
		})
	);
	return { keeper, problems, encoded, state };
}

type Tab = Awaited<ReturnType<typeof tab>>;

/** Puts a new world on the map and runs its pipeline, as far as the keeper can tell. */
function generate({ keeper }: Tab, seed: string): World {
	const world = createWorld({ seed });
	keeper.replace(world);
	run(keeper, world);
	return world;
}

function run(keeper: WorldKeeper, world: World): void {
	keeper.runStarted(world);
	if (!world.graphs.has(GRAPH_CONTROL_POINTS)) world.graphs.set(GRAPH_CONTROL_POINTS, new Graph());
	keeper.runEnded(world, true);
}

function edit({ keeper }: Tab, world: World): void {
	setStepParameter(world, 'height', 'maxElevation', 3000 + world.edits.length);
	keeper.edited();
}

const seeds = ({ keeper }: Tab) => keeper.recents.map((saved) => saved.seed);

describe.concurrent('keeping worlds', () => {
	it('saves a change made during a save, after it', async () => {
		const here = await tab(new IDBFactory());
		const world = generate(here, 'a');
		expect(here.keeper.state).toBe('unsaved');
		let open = (): void => {};
		here.state.gate = new Promise((resolve) => (open = resolve));
		await until(() => here.keeper.state === 'saving');
		await until(() => here.encoded.length === 1);
		edit(here, world);
		open();
		here.state.gate = null;
		await until(() => here.keeper.recents.length === 1);
		expect(here.keeper.state).toBe('unsaved');
		expect(here.keeper.atRisk).toBe(true);
		await until(() => here.keeper.state === 'saved');
		expect(here.encoded).toEqual([0, 1]);
		expect(here.keeper.atRisk).toBe(false);
		expect(editsIn(await here.keeper.read(here.keeper.currentKey!))).toBe(1);
	});

	it('does not save while a stage runs', async () => {
		const here = await tab(new IDBFactory());
		const world = generate(here, 'a');
		await until(() => here.keeper.state === 'saved');
		edit(here, world);
		here.keeper.runStarted(world);
		await pause(1500);
		expect(here.encoded).toEqual([0]);
		expect(here.keeper.state).toBe('unsaved');
		here.keeper.runEnded(world, true);
		await until(() => here.keeper.state === 'saved');
		expect(here.encoded).toEqual([0, 1]);
	});

	it('saves a world replaced at once, and offers the way back until the next edit', async () => {
		const here = await tab(new IDBFactory());
		const first = generate(here, 'a');
		edit(here, first);
		const key = here.keeper.currentKey!;
		const second = generate(here, 'b');
		expect(here.keeper.previous).toEqual({ key, seed: 'a' });
		await until(() => seeds(here).includes('a'));
		expect(editsIn(await here.keeper.read(key))).toBe(1);
		await until(() => here.keeper.state === 'saved');
		expect(seeds(here)).toEqual(['b', 'a']);
		edit(here, second);
		expect(here.keeper.previous).toBeNull();
	});

	it('saves a world replaced while a stage runs on it once the run ends', async () => {
		const here = await tab(new IDBFactory());
		const first = createWorld({ seed: 'a' });
		here.keeper.replace(first);
		here.keeper.runStarted(first);
		first.graphs.set(GRAPH_CONTROL_POINTS, new Graph());
		const second = createWorld({ seed: 'b' });
		here.keeper.replace(second);
		await pause(50);
		expect(here.encoded).toEqual([]);
		here.keeper.runEnded(first, true);
		await until(() => seeds(here).includes('a'));
		run(here.keeper, second);
		await until(() => here.keeper.state === 'saved');
		expect(seeds(here)).toEqual(['b', 'a']);
	});

	it('makes a new record for a world that another tab has', async () => {
		const factory = new IDBFactory();
		const one = await tab(factory);
		const world = generate(one, 'a');
		await until(() => one.keeper.state === 'saved');
		const key = one.keeper.currentKey!;

		const two = await tab(factory);
		const opened = await two.keeper.open(key);
		expect(opened.copy).toBe(true);
		const copy = createWorld({ seed: 'a' });
		copy.graphs.set(GRAPH_CONTROL_POINTS, new Graph());
		two.keeper.replace(copy, { opened });
		edit(two, copy);
		await until(() => two.keeper.state === 'saved');
		expect(two.keeper.currentKey).not.toBe(key);
		expect(seeds(two)).toEqual(['a', 'a']);
		expect(editsIn(await one.keeper.read(key))).toBe(0);

		// Left by the first tab, it is free, and opening it makes no new record.
		one.keeper.replace(createWorld({ seed: 'c' }));
		const again = await two.keeper.open(key);
		expect([again.key, again.copy]).toEqual([key, false]);
		expect(world.edits).toHaveLength(0);
	});

	it('says once that nothing can be stored, and asks only for edits not exported', async () => {
		const here = await tab(null);
		expect(here.problems).toEqual(['refused']);
		const world = generate(here, 'a');
		await pause(1200);
		expect(here.keeper.mustAsk()).toBe(false);
		expect(here.keeper.atRisk).toBe(false);
		edit(here, world);
		expect(here.keeper.mustAsk()).toBe(true);
		expect(here.keeper.atRisk).toBe(true);
		here.keeper.exported(world, 1);
		expect(here.keeper.mustAsk()).toBe(false);
		expect(here.keeper.atRisk).toBe(false);
		edit(here, world);
		expect(here.keeper.mustAsk()).toBe(true);
		here.keeper.giveUp();
		here.keeper.replace(createWorld({ seed: 'b' }));
		expect(here.keeper.previous).toBeNull();
		expect(here.keeper.atRisk).toBe(false);
		await pause(1200);
		expect(here.problems).toEqual(['refused']);
	});

	it('asks for an edit made after an exported one was undone', async () => {
		const here = await tab(null);
		const world = generate(here, 'a');
		edit(here, world);
		here.keeper.exported(world, 1);
		await until(() => here.keeper.failed);
		world.edits = [];
		here.keeper.edited();
		expect(here.keeper.mustAsk()).toBe(false);
		edit(here, world);
		expect(here.keeper.mustAsk()).toBe(true);
	});

	it('has nothing to lose in a detail chosen before there is a world', async () => {
		const here = await tab(null);
		const world = createWorld({ seed: 'none yet' });
		here.keeper.replace(world);
		edit(here, world);
		expect(here.keeper.state).toBe('saved');
		expect(here.keeper.mustAsk()).toBe(false);
		expect(here.keeper.atRisk).toBe(false);
	});

	it('holds a replaced world that turns out not to fit', async () => {
		const here = await tab(new IDBFactory());
		generate(here, 'kept');
		await until(() => here.keeper.state === 'saved');
		const world = generate(here, 'a');
		edit(here, world);
		const key = here.keeper.currentKey!;
		// The storage here never fills up, so the step before it fails as it would.
		let fail = (): void => {};
		here.state.gate = new Promise((_, reject) => {
			fail = () => reject(new DOMException('full', 'QuotaExceededError'));
		});
		here.keeper.replace(createWorld({ seed: 'b' }));
		await until(() => here.encoded.length === 2);
		fail();
		await until(() => here.keeper.failed);
		expect(here.problems).toEqual(['full']);
		expect(here.keeper.previous).toEqual({ key, seed: 'a' });
		expect(here.keeper.atRisk).toBe(true);
		expect(here.keeper.holds(key)).toBe(true);
		here.state.gate = null;
		expect(here.keeper.putBack(key)).toEqual({ world, made: true });
		await until(() => here.keeper.state === 'saved');
		expect(here.keeper.failed).toBe(false);
	});

	it('does not save again a world removed from the list, until it changes', async () => {
		const here = await tab(new IDBFactory());
		const world = generate(here, 'a');
		await until(() => here.keeper.state === 'saved');
		await here.keeper.remove(here.keeper.currentKey!);
		expect(seeds(here)).toEqual([]);
		await pause(1200);
		expect(seeds(here)).toEqual([]);
		edit(here, world);
		await until(() => seeds(here).length === 1);
	});
});
