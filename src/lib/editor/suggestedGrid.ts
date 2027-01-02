import { isHandheld } from '$world/parallel/device.js';
import { defaultResolutionFor } from '$world/model/world.js';
import type { WorldExtent } from '$world/model/types.js';

/** What a browser tells of its computer, as far as it does. */
export interface Device {
	/** Gigabytes of memory, rounded. Only Chromium says, and 8 at most. */
	memory?: number;
	/** Processor cores, which browsers that protect privacy make up. */
	cores?: number;
	/** A phone or a tablet. */
	handheld: boolean;
}

/** The grid to start a new world from, in cells along its longer side. */
export interface SuggestedGrid {
	cells: number;
	/** The one usual for a world of this size. */
	usual: number;
	/** Why it is lower than that, if it is. */
	reason?: 'device' | 'crash';
}

/**
 * The most suggested where memory is short. In Safari a planet then peaks at
 * two thirds of what the usual 1536 cells take; fewer cells save no more.
 */
export const MOST_CELLS_WHEN_SHORT = 768;

/** The grids to pick from, each a third or a half finer than the last but for the coarsest. */
export const GRID_STEPS = [32, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048] as const;

export function thisDevice(): Device {
	const told = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined;
	return {
		memory: told?.deviceMemory,
		cores: told?.hardwareConcurrency,
		handheld: isHandheld()
	};
}

/** Whether a planet on the usual grid is likely too much. What is not told does not count. */
export function isWeak({ memory, cores, handheld }: Device): boolean {
	return (memory !== undefined && memory <= 2) || (handheld && cores !== undefined && cores <= 2);
}

/** `crashed`: a finer grid than `MOST_CELLS_WHEN_SHORT` has crashed this browser. */
export function suggestGrid(extent: WorldExtent, device: Device, crashed: boolean): SuggestedGrid {
	const usual = defaultResolutionFor(extent);
	const reason = crashed ? 'crash' : isWeak(device) ? 'device' : undefined;
	if (!reason || usual <= MOST_CELLS_WHEN_SHORT) return { cells: usual, usual };
	return { cells: MOST_CELLS_WHEN_SHORT, usual, reason };
}

/**
 * The next grid to pick, finer or coarser, if there is one. `cells` need not
 * be among them: a custom size and an imported world have grids of their own.
 */
export function nextGrid(cells: number, towards: 'finer' | 'coarser'): number | undefined {
	return towards === 'finer'
		? GRID_STEPS.find((step) => step > cells)
		: GRID_STEPS.findLast((step) => step < cells);
}
