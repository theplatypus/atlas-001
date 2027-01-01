import { describe, expect, it } from 'vitest';
import { CrashWatch } from '../../src/lib/editor/crashWatch.js';
import type { WatchedPage } from '../../src/lib/editor/crashWatch.js';

/** A browser whose tabs share its storage and locks. */
function browser() {
	const kept = new Map<string, string>();
	const locks = new Map<string, object>();
	const storage = {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key),
		key: (i: number) => [...kept.keys()][i] ?? null,
		get length() {
			return kept.size;
		}
	};
	const open = () => {
		const tab = {};
		const request = async (name: string, ...rest: unknown[]) => {
			const then = rest.at(-1) as (lock: object | null) => unknown;
			const ifAvailable = rest.length > 1;
			await Promise.resolve();
			if (locks.has(name)) {
				if (ifAvailable) return then(null);
				throw new Error('Not needed here');
			}
			locks.set(name, tab);
			try {
				return await then({});
			} finally {
				locks.delete(name);
			}
		};
		const window = new EventTarget();
		const document = Object.assign(new EventTarget(), {
			visibilityState: 'visible' as DocumentVisibilityState
		});
		const page = { storage, locks: { request }, window, document } as unknown as WatchedPage;
		const watch = new CrashWatch(page);
		return {
			watch,
			show(visible: boolean) {
				document.visibilityState = visible ? 'visible' : 'hidden';
				document.dispatchEvent(new Event('visibilitychange'));
			},
			/** Nothing is told to the page; its locks go. */
			crash() {
				for (const [name, holder] of locks) if (holder === tab) locks.delete(name);
			},
			leave() {
				window.dispatchEvent(new Event('pagehide'));
				this.crash();
			}
		};
	};
	return { open, kept };
}
/** Long enough for the page's lock to be granted. */
const granted = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A tab making a world on `cells`. */
async function working(at: ReturnType<typeof browser>, cells = 1536) {
	const tab = at.open();
	await granted();
	tab.watch.begin(cells);
	return tab;
}

describe('crashWatch', () => {
	it('notices a crash, once, and remembers that the grid was too fine', async () => {
		const at = browser();
		(await working(at)).crash();
		const next = at.open();
		expect(next.watch.tooFine).toBe(false);
		expect(await next.watch.lastCrash()).toEqual({ cells: 1536 });
		expect(next.watch.tooFine).toBe(true);
		expect(await next.watch.lastCrash()).toBeNull();
		expect(await at.open().watch.lastCrash()).toBeNull();
		expect(at.open().watch.tooFine).toBe(true);
	});

	it('notices one before the lock was there to be written under', async () => {
		const at = browser();
		const tab = at.open();
		tab.watch.begin(1536);
		await granted();
		tab.crash();
		expect(await at.open().watch.lastCrash()).toEqual({ cells: 1536 });
	});

	it('does not take leaving, a world drawn or a failed run for one', async () => {
		const at = browser();
		(await working(at)).leave();
		for (const worked of [true, false]) {
			const tab = await working(at);
			tab.watch.end(worked);
			tab.crash();
		}
		expect(await at.open().watch.lastCrash()).toBeNull();
	});

	it('does not count a page closed out of sight, and goes on once it is back', async () => {
		const at = browser();
		const tab = await working(at);
		tab.show(false);
		expect(at.kept.size).toBe(0);
		tab.show(true);
		expect(at.kept.size).toBe(1);
		tab.show(false);
		tab.crash();
		expect(await at.open().watch.lastCrash()).toBeNull();
	});

	it('leaves another tab at work alone', async () => {
		const at = browser();
		const first = await working(at);
		const second = at.open();
		expect(await second.watch.lastCrash()).toBeNull();
		first.crash();
		expect(await at.open().watch.lastCrash()).toEqual({ cells: 1536 });
	});

	it('suggests no lower after a crash on the lowered grid, and ignores small worlds', async () => {
		const at = browser();
		(await working(at, 768)).crash();
		const next = at.open();
		expect(await next.watch.lastCrash()).toEqual({ cells: 768 });
		expect(next.watch.tooFine).toBe(false);
		expect(next.watch.begin(512)).toBe(false);
		expect(at.kept.size).toBe(0);
	});

	it('forgets the crash once a finer world has been made and drawn', async () => {
		const at = browser();
		(await working(at)).crash();
		const next = at.open();
		await next.watch.lastCrash();
		await granted();
		next.watch.begin(768);
		next.watch.end(true);
		next.watch.begin(1536);
		next.watch.end(false);
		expect(next.watch.tooFine).toBe(true);
		next.watch.begin(1536);
		next.watch.end(true);
		expect(next.watch.tooFine).toBe(false);
	});
});
