import { GLOBE_EXTENT } from '../../../src/lib/world/model/planetGrid.js';
import type { World } from '../../../src/lib/world/model/types.js';
import { createWorld, setStepParameter } from '../../../src/lib/world/model/world.js';

/**
 * The worlds `plainsDetail.json` was recorded on, by the name of their entry,
 * not generated yet. The fixture is older than much of the terrain: what has
 * changed the stored ground under its plains since is turned off, so the test
 * compares the detail alone.
 */
export function plainsWorlds(): Record<string, World> {
	const region = createWorld({ seed: 'zoom-detail' });
	const planet = createWorld({ seed: 'erosion-noise-planet', extent: GLOBE_EXTENT });
	for (const w of [region, planet]) {
		// Control points as they were before the Poisson-disc sampler.
		setStepParameter(w, 'controlPoints', 'sampler', 'dart');
		// Recorded without intra-plate heights, which raise some of its plains,
		// and without arc volcanoes or coastal islands, which change the sea
		// floor its coastal plains are read with.
		setStepParameter(w, 'height', 'hotspotRelief', 0);
		setStepParameter(w, 'height', 'ancientRelief', 0);
		setStepParameter(w, 'height', 'arcVolcanoes', 0);
		setStepParameter(w, 'height', 'coastalIslands', 0);
		setStepParameter(w, 'landMask', 'continentalIslands', 0);
		// Nor with land sunk near closed edges, which moves the coasts there.
		setStepParameter(w, 'height', 'islandsOffEdges', false);
		// Nor with the climate that keeps its water, the relief it shapes, or
		// the sediment laid on it, which have other rivers and other ground.
		setStepParameter(w, 'height', 'deposition', 0);
		setStepParameter(w, 'climate', 'conserveMoisture', false);
		setStepParameter(w, 'climate', 'evaporationModel', 'mean');
		setStepParameter(w, 'skeleton', 'snowline', 'latitude');
		setStepParameter(w, 'skeleton', 'rainErosion', 0);
		// Nor with water spreading over open ground, which moves the springs.
		setStepParameter(w, 'flow', 'diffuseFlow', 0);
	}
	return { region, planet };
}
