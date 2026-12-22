import { describe, it } from 'vitest';
import { expectSoundNetwork, generatePreset } from './helpers/riverNetwork.js';

describe('river network of a planet', () => {
	it('meets only at nodes and runs downhill, across the antimeridian too', async () => {
		expectSoundNetwork(await generatePreset('planet', 'bench-1'));
	}, 120_000);
});
