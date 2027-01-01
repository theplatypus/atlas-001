import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isHandheld } from '../../src/lib/world/parallel/device.js';
import { installBrowserRowPool } from '../../src/lib/world/parallel/browserPool.js';
import { setRowPoolFactory } from '../../src/lib/world/parallel/rows.js';
import { startStageWorkers, stopStageWorkers } from '../../src/lib/world/pipeline/stageWorkers.js';

/** The workers alive, by file name. */
const alive = new Set<FakeWorker>();
class FakeWorker {
	readonly name: string;
	constructor(url: URL) {
		this.name = url.pathname.split('/').pop()!;
		alive.add(this);
	}
	postMessage(): void {}
	addEventListener(): void {}
	terminate(): void {
		alive.delete(this);
	}
}
const names = () => [...alive].map((worker) => worker.name).sort();
const STAGES = ['climate.worker.ts', 'flow.worker.ts', 'height.worker.ts', 'skeleton.worker.ts'];
const WITH_THREADS = [...STAGES, 'rows.worker.ts', 'rows.worker.ts'].sort();

beforeEach(() => {
	vi.stubGlobal('window', {});
	vi.stubGlobal('Worker', FakeWorker);
	vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
});
afterEach(() => {
	stopStageWorkers();
	setRowPoolFactory(undefined);
	vi.unstubAllGlobals();
});

describe('stage workers', () => {
	it('all stop, row threads included, and start again when needed', () => {
		installBrowserRowPool();
		startStageWorkers();
		expect(names()).toEqual(WITH_THREADS);
		stopStageWorkers();
		expect(names()).toEqual([]);
		startStageWorkers();
		expect(names()).toEqual(WITH_THREADS);
	});
});

describe('handheld devices', () => {
	it('are those whose main pointer is a finger', () => {
		expect(isHandheld()).toBe(false);
		vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));
		expect(isHandheld()).toBe(true);
	});
});
