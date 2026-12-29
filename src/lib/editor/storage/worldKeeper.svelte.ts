import { GRAPH_CONTROL_POINTS } from '$world/model/types.js';
import type { World } from '$world/model/types.js';
import { claimWorld } from './claim.js';
import type { WorldFiles } from './encodeAtOnce.js';
import type { SavedWorld, SavedWorlds } from './savedWorlds.js';

/** Of the world on the map: saved as it is, being saved, or changed since. */
export type SaveState = 'saved' | 'saving' | 'unsaved';

/** Why worlds cannot be saved: no room is left, or the browser does not store them. */
export type SaveProblem = 'full' | 'refused';

/**
 * Makes a world's files, without holding the page up. Null when `changed` came
 * to say yes before the world was copied.
 */
type Encode = (world: World, changed: () => boolean) => Promise<WorldFiles | null>;

/** A saved world about to be put on the map again. */
export interface Opened {
	key: string;
	changedAt: number;
	usedAt: number;
	/** Gives the world back to other tabs. */
	release: (() => void) | null;
	/** Another tab has it on its map, so this one is a new world, not saved yet. */
	copy: boolean;
}

/** A world on the map, or one that left it and is not saved yet. */
interface Kept {
	world: World;
	key: string;
	release: (() => void) | null;
	/** How many times it has changed, and how many of those are saved. */
	changes: number;
	saved: number;
	changedAt: number;
	/** When it left the map; null while it is on it. */
	leftAt: number | null;
	/** Whether it has been generated, or opened, and so can be drawn. */
	made: boolean;
	/** Whether the browser has some version of it. */
	stored: boolean;
	/** How many of its edits a file on disk has. */
	exportedEdits: number;
	saving: boolean;
	failed: boolean;
	/** Removed, or given up, by the user: not to be saved until it changes again. */
	dropped: boolean;
}

const DELAY_MS = 1000;

const isDirty = (kept: Kept): boolean => kept.saved !== kept.changes;
/** Whether it has edits that no file on disk has. */
const hasUnexported = (kept: Kept): boolean => kept.world.edits.length > kept.exportedEdits;
const newKey = (): string =>
	`${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`;

/**
 * Saves the world on the map as it is worked on, and keeps the ones it
 * replaces. It says when to save; `SavedWorlds` says how.
 *
 * A world is saved a moment after its last change, and never while a stage
 * runs on it, since it is then half made. It does nothing until `start`.
 */
export class WorldKeeper {
	state = $state<SaveState>('saved');
	/** The saved worlds, latest first: the one on the map among them. */
	recents = $state.raw<SavedWorld[]>([]);
	/** Whether `recents` has been read, or cannot be. */
	ready = $state(false);
	/** Whether the last attempt to store failed. */
	failed = $state(false);
	/** The world the one on the map replaced, until that one is edited. */
	previous = $state.raw<{ key: string; seed: string } | null>(null);
	/** The key of the world on the map. */
	currentKey = $state<string | null>(null);

	#storage: SavedWorlds | null = null;
	readonly #encode: Encode;
	readonly #report: (problem: SaveProblem) => void;
	#current: Kept | null = null;
	/** The worlds that left the map and are not saved yet, by key. */
	readonly #left = new Map<string, Kept>();
	#running: World | null = null;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#told = false;
	#askedToPersist = false;
	#lastTick = 0;

	constructor(encode: Encode, report: (problem: SaveProblem) => void) {
		this.#encode = encode;
		this.#report = report;
	}

	/** Reads what is saved, and saves from now on. */
	async start(storage: SavedWorlds): Promise<void> {
		this.#storage = storage;
		// A browser that takes its time must not hold the welcome card back.
		const waited = setTimeout(() => (this.ready = true), 1000);
		try {
			this.recents = await storage.list();
		} catch (error) {
			this.#fail(error);
		}
		clearTimeout(waited);
		this.ready = true;
	}

	/** Reads the list again: another tab may have saved. */
	async refresh(): Promise<void> {
		if (!this.#storage) return;
		try {
			this.recents = await this.#storage.list();
		} catch {
			// The next save says so if it still fails.
		}
	}

	// --- the world on the map ----------------------------------------------

	/**
	 * Notes that `world` replaces the one on the map, which is kept: saved
	 * first if it has changed since it last was.
	 */
	replace(world: World, from: { opened?: Opened; imported?: boolean } = {}): void {
		const { opened, imported = false } = from;
		this.#leave(opened ? opened.usedAt - 0.5 : this.#tick());
		this.#take({
			world,
			key: opened?.key ?? newKey(),
			release: opened?.release ?? null,
			changes: imported || opened?.copy ? 1 : 0,
			saved: 0,
			changedAt: opened?.changedAt ?? Date.now(),
			leftAt: null,
			made: world.graphs.has(GRAPH_CONTROL_POINTS),
			stored: opened !== undefined && !opened.copy,
			exportedEdits: opened || imported ? world.edits.length : 0,
			saving: false,
			failed: false,
			dropped: false
		});
	}

	/** Whether it still holds a world that left the map: one not saved yet, or that could not be. */
	holds(key: string): boolean {
		return this.#left.has(key);
	}

	/** Puts back on the map a world it holds. `made` is whether there is something to draw. */
	putBack(key: string): { world: World; made: boolean } {
		const kept = this.#left.get(key);
		if (!kept) throw new Error(`Not held: ${key}`);
		this.#leave(this.#tick());
		this.#left.delete(key);
		kept.leftAt = null;
		this.#take(kept);
		return { world: kept.world, made: kept.made };
	}

	/** The world on the map was edited, or an edit of it undone. */
	edited(): void {
		const kept = this.#current;
		if (!kept || !this.#storage) return;
		// The map detail can be chosen before there is a world: nothing to keep yet.
		if (!kept.made && !kept.stored && this.#running !== kept.world) return;
		// Its first edit settles on it. A world only this tab has stays on offer.
		if (this.previous && !this.#left.get(this.previous.key)?.failed) this.previous = null;
		// An edit made after an undo is not the one that was exported.
		kept.exportedEdits = Math.min(kept.exportedEdits, kept.world.edits.length);
		kept.changedAt = Date.now();
		this.#changed(kept);
		if (!this.#askedToPersist) {
			this.#askedToPersist = true;
			// Refused, or not known to this browser, it saves all the same.
			void globalThis.navigator?.storage?.persist?.().catch(() => false);
		}
	}

	/** A file was made of a world when it had this many edits. */
	exported(world: World, edits: number): void {
		const kept = this.#find(world);
		if (kept) kept.exportedEdits = Math.max(kept.exportedEdits, edits);
	}

	runStarted(world: World): void {
		this.#running = world;
	}

	runEnded(world: World, changed: boolean): void {
		this.#running = null;
		const kept = this.#find(world);
		if (!kept || !this.#storage) return;
		kept.made = world.graphs.has(GRAPH_CONTROL_POINTS);
		if (changed) this.#changed(kept);
		else if (isDirty(kept)) this.#schedule(kept);
	}

	/**
	 * Whether replacing the world on the map would lose edits for good: its
	 * own, or those of one before it that could not be saved. `openedKey` is
	 * the one that would replace it.
	 */
	mustAsk(openedKey?: string): boolean {
		return this.failed && this.#unsaved().some((k) => k.key !== openedKey && hasUnexported(k));
	}

	/** The user agreed to lose the world on the map. */
	giveUp(): void {
		if (this.#current) this.#current.dropped = true;
	}

	/** Whether closing the page now would lose something. */
	get atRisk(): boolean {
		return this.#unsaved().some((kept) => (this.failed ? hasUnexported(kept) : kept.made));
	}

	// --- the saved worlds --------------------------------------------------

	/** The file of a saved world. */
	async read(key: string): Promise<Uint8Array<ArrayBuffer>> {
		if (!this.#storage) throw new Error('Nothing is saved');
		return this.#storage.read(key);
	}

	/** Takes a saved world that was read, for `replace` to put on the map. */
	async open(key: string): Promise<Opened> {
		const release = await claimWorld(key);
		const changedAt = this.recents.find((saved) => saved.key === key)?.changedAt ?? Date.now();
		const usedAt = this.#tick();
		if (!release) return { key: newKey(), changedAt, usedAt, release, copy: true };
		try {
			// Before the world it replaces is saved, which would take its whole file.
			this.recents = await this.#storage!.touch(key, usedAt);
		} catch {
			// It was read, so it opens. Saving it says if the storage is gone.
		}
		return { key, changedAt, usedAt, release, copy: false };
	}

	async remove(key: string): Promise<void> {
		if (!this.#storage) return;
		if (this.previous?.key === key) this.previous = null;
		const kept = this.#current?.key === key ? this.#current : this.#left.get(key);
		if (kept) {
			kept.dropped = true;
			this.#letGo(kept);
		}
		try {
			this.recents = await this.#storage.remove(key);
		} catch (error) {
			this.#fail(error);
		}
	}

	// -----------------------------------------------------------------------

	#take(kept: Kept): void {
		this.#current = kept;
		this.currentKey = kept.key;
		if (isDirty(kept)) this.#schedule(kept);
		this.#showState();
	}

	/** The world on the map leaves it. */
	#leave(leftAt: number): void {
		clearTimeout(this.#timer);
		// Those that could not be saved were on offer until now.
		for (const kept of this.#left.values()) {
			if (!kept.saving && this.#running !== kept.world) this.#letGo(kept);
		}
		this.previous = null;
		const kept = this.#current;
		if (!kept || !this.#storage) return;
		kept.leftAt = leftAt;
		const running = this.#running === kept.world;
		if (kept.dropped || !(kept.made || kept.stored || running)) {
			this.#letGo(kept);
			return;
		}
		this.previous = { key: kept.key, seed: kept.world.metadata.seed };
		if (isDirty(kept) || running) {
			// Saved at once, or when the run on it ends.
			this.#left.set(kept.key, kept);
			void this.#save(kept);
		} else this.#letGo(kept);
	}

	/** Nothing more to do for a world that is not on the map. */
	#letGo(kept: Kept): void {
		if (kept === this.#current && kept.leftAt === null) return;
		this.#left.delete(kept.key);
		kept.release?.();
		kept.release = null;
	}

	/** The worlds with changes that are not saved, given up ones apart. */
	#unsaved(): Kept[] {
		const all = [...(this.#current ? [this.#current] : []), ...this.#left.values()];
		return all.filter((kept) => isDirty(kept) && !kept.dropped);
	}

	#find(world: World): Kept | undefined {
		if (this.#current?.world === world) return this.#current;
		return [...this.#left.values()].find((kept) => kept.world === world);
	}

	#changed(kept: Kept): void {
		kept.changes += 1;
		kept.dropped = false;
		this.#schedule(kept);
		this.#showState();
	}

	#schedule(kept: Kept): void {
		if (!this.#storage) return;
		if (kept !== this.#current) {
			void this.#save(kept);
			return;
		}
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.#save(kept), DELAY_MS);
	}

	async #save(kept: Kept): Promise<void> {
		const storage = this.#storage;
		const { world } = kept;
		const halfMade = (): boolean => this.#running === world;
		if (!storage || kept.saving || kept.dropped || !isDirty(kept)) return;
		if (halfMade() || !world.graphs.has(GRAPH_CONTROL_POINTS)) return;
		kept.saving = true;
		kept.failed = false;
		this.#showState();
		try {
			// Before the work of encoding, which would be for nothing.
			await storage.open();
			kept.release ??= await claimWorld(kept.key);
			if (halfMade()) return;
			const { changes, changedAt } = kept;
			const files = await this.#encode(world, () => halfMade() || kept.changes !== changes);
			// Changed meanwhile, it is saved after that change instead.
			if (!files || kept.dropped) return;
			const { seed, extent } = world.metadata;
			this.recents = await storage.put({
				key: kept.key,
				seed,
				extent: { ...extent },
				changedAt,
				usedAt: kept.leftAt ?? this.#tick(),
				...files
			});
			kept.saved = changes;
			kept.stored = true;
			this.failed = false;
			// Removed from the list meanwhile.
			if (kept.dropped) this.recents = await storage.remove(kept.key);
		} catch (error) {
			kept.failed = true;
			// This tab alone has it.
			if (kept !== this.#current) this.previous = { key: kept.key, seed: world.metadata.seed };
			this.#fail(error);
		} finally {
			kept.saving = false;
			const onMap = kept === this.#current;
			if (isDirty(kept) && !kept.failed && !kept.dropped) this.#schedule(kept);
			else if (!onMap && !kept.failed) this.#letGo(kept);
			this.#showState();
		}
	}

	#showState(): void {
		const kept = this.#current;
		if (!kept || !isDirty(kept)) this.state = 'saved';
		else this.state = kept.saving ? 'saving' : 'unsaved';
	}

	#fail(error: unknown): void {
		this.failed = true;
		if (this.#told) return;
		this.#told = true;
		const full = error instanceof DOMException && error.name === 'QuotaExceededError';
		this.#report(full ? 'full' : 'refused');
	}

	/** The time, later at each call: it orders the saved worlds. */
	#tick(): number {
		this.#lastTick = Math.max(Date.now(), this.#lastTick + 1);
		return this.#lastTick;
	}
}
