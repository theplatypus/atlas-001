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

/** As the height stage's parameter allows. */
export const GRID_LIMITS = { min: 32, max: 2048, step: 32 } as const;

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

/** The nearest grid that can be used. */
export function allowedGrid(cells: number): number {
	const { min, max, step } = GRID_LIMITS;
	return Math.max(min, Math.min(max, Math.round(cells / step) * step));
}
