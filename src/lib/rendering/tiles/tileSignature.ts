import type { World } from '$world/model/types.js';
import { FIELD_TEMPERATURE_SUMMER } from '$world/model/types.js';
import { digestField } from '$world/pipeline/digest.js';

/**
 * Stages whose output decides what close-zoom tiles hold: `water` for the
 * lakes, `skeleton` for the mountains, `biomeMap` for the sea ice's outline.
 */
const TILE_INPUTS = [
	'regions',
	'landMask',
	'plates',
	'skeleton',
	'height',
	'rivers',
	'water',
	'biomes',
	'biomeMap'
];

/**
 * What a world's tiles are made of, as a string: equal for two worlds whose
 * tiles would be the same, judged by the content hashes the pipeline records
 * for the stages tiles read, the summer temperature (which places snow on the
 * relief) and the edit count.
 *
 * The summer temperature is digested alone rather than read from the climate
 * stage's record, so the climate's other outputs do not rebuild tiles.
 */
export function tileSignature(
	world: World,
	regionProps: Record<string, Record<string, unknown>>
): string {
	const provenance = world.pipeline.provenance;
	const summer = world.fields.get(FIELD_TEMPERATURE_SUMMER);
	return JSON.stringify([
		world.metadata.seed,
		world.edits.length,
		TILE_INPUTS.map((step) => provenance[step]?.outputHashes ?? null),
		summer ? digestField(summer) : null,
		regionProps
	]);
}
