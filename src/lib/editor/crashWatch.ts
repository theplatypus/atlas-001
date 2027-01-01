import { MOST_CELLS_WHEN_SHORT } from './suggestedGrid.js';

/** What the watch needs of the browser. */
export interface WatchedPage {
	storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
	locks: Pick<LockManager, 'request'>;
	/** Where `visibilitychange` is heard. */
	document: EventTarget & { readonly visibilityState: DocumentVisibilityState };
	/** Where `pagehide` is heard. */
	window: EventTarget;
}

/** What the page was at when its browser closed it. */
export interface Crash {
	/** The world's grid, in cells along its longer side. */
	cells: number;
}

const RUN = 'atlas-001:run:';
const TOO_FINE = 'atlas-001:grid-crash';
const pageLock = (id: string) => `atlas-001:page:${id}`;
/** A page that has just crashed takes a moment to let go of its lock. */
const LETTING_GO_MS = 200;

/** The browser's own, or none where it cannot tell a crash from another tab. */
export function thisPage(): WatchedPage | null {
	try {
		const { localStorage: storage, document, window, navigator } = globalThis;
		if (!storage || !document || !window || !navigator?.locks) return null;
		return { storage, locks: navigator.locks, document, window };
	} catch {
		// Storage is refused in some private windows.
		return null;
	}
}

/**
 * Notices that the browser closed the page for taking too much memory, which
 * it tells nobody. While a large world is made and first drawn there is a
 * note of it in storage, which leaving the page takes away and a crash does
 * not. The page holds a lock for as long as it lives, so that another tab
 * does not take a run under way for a crash.
 */
export class CrashWatch {
	readonly #page: WatchedPage;
	readonly #id = Math.random().toString(36).slice(2);
	/** The grid of the world being made or drawn, if it is worth watching. */
	#cells: number | null = null;
	#locked = false;

	constructor(page: WatchedPage) {
		this.#page = page;
		void page.locks
			.request(pageLock(this.#id), () => {
				this.#locked = true;
				this.#write();
				return new Promise<never>(() => {});
			})
			.catch(() => {});
		page.window.addEventListener('pagehide', () => this.#erase());
		// Phones close pages out of sight as a matter of course.
		page.document.addEventListener('visibilitychange', () => this.#write());
	}

	/** The crash the last visit ended with, if it did. Told once. */
	async lastCrash(): Promise<Crash | null> {
		let worst: Crash | null = null;
		for (const key of this.#notes()) {
			if (!(await this.#isGone(key.slice(RUN.length)))) continue;
			const cells = Number(this.#read(key));
			this.#set(key, null);
			if (cells > (worst?.cells ?? 0)) worst = { cells };
		}
		if (worst && worst.cells > MOST_CELLS_WHEN_SHORT) this.#set(TOO_FINE, String(worst.cells));
		return worst;
	}

	/** Whether a finer grid than is suggested where memory is short has crashed, and none has worked since. */
	get tooFine(): boolean {
		return this.#read(TOO_FINE) !== null;
	}

	/** A world on this grid is being made, or put on the map. Returns whether it is watched. */
	begin(cells: number): boolean {
		this.#cells = cells >= MOST_CELLS_WHEN_SHORT ? cells : null;
		this.#write();
		return this.#cells !== null;
	}

	/** It is over. `worked`: the world was both made and drawn. */
	end(worked: boolean): void {
		if (worked && this.#cells !== null && this.#cells > MOST_CELLS_WHEN_SHORT) {
			this.#set(TOO_FINE, null);
		}
		this.#cells = null;
		this.#erase();
	}

	#write(): void {
		const inSight = this.#page.document.visibilityState === 'visible';
		if (this.#cells !== null && this.#locked && inSight) {
			this.#set(RUN + this.#id, String(this.#cells));
		} else {
			this.#erase();
		}
	}

	#erase(): void {
		this.#set(RUN + this.#id, null);
	}

	#notes(): string[] {
		const { storage } = this.#page;
		const keys: string[] = [];
		try {
			for (let i = 0; i < storage.length; i++) keys.push(storage.key(i)!);
		} catch {
			// Nothing can be read: nothing is known.
		}
		return keys.filter((key) => key.startsWith(RUN) && key !== RUN + this.#id);
	}

	async #isGone(id: string): Promise<boolean> {
		const free = () =>
			this.#page.locks
				.request(pageLock(id), { ifAvailable: true }, (lock) => lock !== null)
				.catch(() => false);
		if (await free()) return true;
		await new Promise((resolve) => setTimeout(resolve, LETTING_GO_MS));
		return free();
	}

	#read(key: string): string | null {
		try {
			return this.#page.storage.getItem(key);
		} catch {
			return null;
		}
	}

	#set(key: string, value: string | null): void {
		try {
			if (value === null) this.#page.storage.removeItem(key);
			else this.#page.storage.setItem(key, value);
		} catch {
			// No room, or refused: a crash then goes unnoticed.
		}
	}
}
