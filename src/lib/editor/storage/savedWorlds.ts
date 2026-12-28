import type { WorldExtent } from '$world/model/types.js';

/** How many worlds are kept, and how many of them as whole files. */
export const WORLDS_KEPT = 10;
export const WHOLE_FILES_KEPT = 2;

/** What the list of saved worlds says of each. */
export interface SavedWorld {
	/** Made when the world was put on the map: two worlds of one seed have one each. */
	key: string;
	seed: string;
	extent: WorldExtent;
	/** When the world last changed, in milliseconds since 1970. */
	changedAt: number;
	/** When it was last on the map. The list is in this order, latest first. */
	usedAt: number;
}

/** A world to save: the two files `worldSerializer` makes of it. */
export interface WorldToSave extends SavedWorld {
	file: Uint8Array<ArrayBuffer>;
	recipe: Uint8Array<ArrayBuffer>;
}

type WorldRow = SavedWorld & { recipe: Uint8Array<ArrayBuffer> };

const DATABASE = 'atlas-001';
const VERSION = 1;
const WORLDS = 'worlds';
/** The whole files, by key. Apart from the rest, so that listing the worlds does not read them. */
const FILES = 'files';

/**
 * The worlds saved in the browser, in its IndexedDB. It knows nothing of when
 * to save. Every method rejects when the browser cannot store.
 */
export class SavedWorlds {
	#database: Promise<IDBDatabase> | null = null;
	readonly #factory: () => IDBFactory;

	/** `factory` is only called when needed: reading `indexedDB` throws where storage is turned off. */
	constructor(factory: () => IDBFactory = () => indexedDB) {
		this.#factory = factory;
	}

	/** Opens the database, or finds out that it cannot be. */
	async open(): Promise<void> {
		await this.#open();
	}

	/** The saved worlds, latest first. */
	async list(): Promise<SavedWorld[]> {
		const database = await this.#open();
		return summaries(await done(database.transaction(WORLDS).objectStore(WORLDS).getAll()));
	}

	/**
	 * Saves a world, over the one with the same key if there is one. All but the
	 * latest worlds then lose their whole file, or go. It all happens or none of
	 * it does. Returns the list as it then is.
	 */
	async put({ file, recipe, ...about }: WorldToSave): Promise<SavedWorld[]> {
		return this.#write(async (worlds, files) => {
			await done(worlds.put({ ...about, recipe } satisfies WorldRow));
			await done(files.put(file, about.key));
			const all = latestFirst(await done<WorldRow[]>(worlds.getAll()));
			for (const { key } of all.slice(WHOLE_FILES_KEPT)) files.delete(key);
			for (const { key } of all.slice(WORLDS_KEPT)) worlds.delete(key);
			return summaries(all.slice(0, WORLDS_KEPT));
		});
	}

	/** The world's file: the whole one while it is kept, then its recipe. */
	async read(key: string): Promise<Uint8Array<ArrayBuffer>> {
		const transaction = (await this.#open()).transaction([WORLDS, FILES]);
		const [file, row] = await Promise.all([
			done<Uint8Array<ArrayBuffer> | undefined>(transaction.objectStore(FILES).get(key)),
			done<WorldRow | undefined>(transaction.objectStore(WORLDS).get(key))
		]);
		const bytes = file ?? row?.recipe;
		if (!bytes) throw new Error('It is no longer saved in this browser');
		return bytes;
	}

	/** Says that a world is on the map again, which makes it the latest. */
	async touch(key: string, usedAt: number): Promise<SavedWorld[]> {
		return this.#write(async (worlds) => {
			const row = await done<WorldRow | undefined>(worlds.get(key));
			if (row) await done(worlds.put({ ...row, usedAt }));
			return summaries(await done(worlds.getAll()));
		});
	}

	async remove(key: string): Promise<SavedWorld[]> {
		return this.#write(async (worlds, files) => {
			await done(worlds.delete(key));
			await done(files.delete(key));
			return summaries(await done(worlds.getAll()));
		});
	}

	/** Runs `work` in one transaction, and waits until what it wrote is stored. */
	async #write<T>(work: (worlds: IDBObjectStore, files: IDBObjectStore) => Promise<T>): Promise<T> {
		const transaction = (await this.#open()).transaction([WORLDS, FILES], 'readwrite');
		const stored = new Promise<void>((resolve, reject) => {
			transaction.oncomplete = () => resolve();
			transaction.onabort = () => reject(transaction.error ?? new Error('The save was cancelled'));
		});
		// A failed request aborts the transaction, whose error says why.
		const [, result] = await Promise.all([
			stored,
			work(transaction.objectStore(WORLDS), transaction.objectStore(FILES))
		]);
		return result;
	}

	#open(): Promise<IDBDatabase> {
		this.#database ??= this.#connect().catch((error: unknown) => {
			// Tried again next time.
			this.#database = null;
			throw error;
		});
		return this.#database;
	}

	async #connect(): Promise<IDBDatabase> {
		const request = this.#factory().open(DATABASE, VERSION);
		request.onupgradeneeded = () => {
			request.result.createObjectStore(WORLDS, { keyPath: 'key' });
			request.result.createObjectStore(FILES);
		};
		const database = await done(request);
		// The browser closes it when the site's data is cleared, and a later
		// version of the app, in another tab, asks for it to be closed.
		database.onclose = () => (this.#database = null);
		database.onversionchange = () => {
			database.close();
			this.#database = null;
		};
		return database;
	}
}

const latestFirst = <T extends SavedWorld>(worlds: T[]): T[] =>
	worlds.sort((a, b) => b.usedAt - a.usedAt);

const summaries = (rows: WorldRow[]): SavedWorld[] =>
	latestFirst(
		rows.map(({ key, seed, extent, changedAt, usedAt }) => ({
			key,
			seed,
			extent,
			changedAt,
			usedAt
		}))
	);

function done<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error('The browser refused to store'));
	});
}
