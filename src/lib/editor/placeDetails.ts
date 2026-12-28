import type { PlaceDetails } from './describe.js';
import { ISLAND_ARC, ISLAND_HOTSPOT } from '$world/model/types.js';
import type { IslandOrigin } from '$world/model/types.js';
import type { BiomeId } from '$world/biome/biomes.js';
import type { Catalogue } from '$i18n/en.js';
import type { Kind } from '$i18n/numbers.js';

/** What raised an island, as the details say it. */
export function islandOriginLabel(origin: IslandOrigin, text: Catalogue): string {
	return origin === ISLAND_HOTSPOT
		? text.place.hotspotVolcano
		: origin === ISLAND_ARC
			? text.place.arcVolcano
			: text.place.coastalIsland;
}

/**
 * The right-click details as DOM, for a map popup, in the language of `text`.
 *
 * Built from nodes rather than an HTML string, so nothing in the world - a
 * name a user typed, one day - can be read as markup.
 */
export function renderPlaceDetails(details: PlaceDetails, text: Catalogue): HTMLElement {
	const root = document.createElement('div');
	root.className = 'place-details';
	root.dataset.testid = 'place-details';

	const heading = (title: string) => {
		const h = document.createElement('h4');
		h.textContent = title;
		root.append(h);
	};
	const rows = (entries: Array<[string, string | undefined]>) => {
		const dl = document.createElement('dl');
		for (const [label, value] of entries) {
			if (value === undefined) continue;
			const dt = document.createElement('dt');
			dt.textContent = label;
			const dd = document.createElement('dd');
			dd.textContent = value;
			dl.append(dt, dd);
		}
		if (dl.childElementCount > 0) root.append(dl);
	};
	const n = text.numbers;
	const said = text.place;
	const known = (kind: Kind, value: number | undefined): string | undefined =>
		value === undefined || !Number.isFinite(value) ? undefined : n.write(kind, value);
	const landOrSea = (land: boolean): string => (land ? said.land : said.sea);
	const biome = (id: BiomeId | undefined): string | undefined => id && text.world.biomes[id];

	heading(n.place(details.lon, details.lat));
	const { here } = details;
	rows([
		[said.surface, here.surface && landOrSea(here.surface === 'land')],
		[said.island, here.island === undefined ? undefined : islandOriginLabel(here.island, text)],
		[said.elevation, known('elevation', here.elevation)],
		[said.biome, biome(here.biome)],
		[said.temperature, known('temperature', here.temperature)],
		[
			said.seasons,
			here.summer !== undefined && here.winter !== undefined
				? n.range('temperature', here.winter, here.summer, 0)
				: undefined
		],
		[said.rainfall, known('rainfall', here.rainfall)],
		[said.growingSeason, known('months', here.growingMonths)]
	]);

	if (details.region) {
		const r = details.region;
		heading(said.region(r.id));
		rows([
			[said.kind, landOrSea(r.land)],
			[said.biome, biome(r.biome)],
			[said.meanElevation, known('elevation', r.elevation)],
			[said.meanTemperature, known('temperature', r.temperature)],
			[said.meanRainfall, known('rainfall', r.rainfall)],
			[said.area, n.write('area', r.areaKm2)]
		]);
	}
	const water = details.water;
	if (water?.lake) {
		const lake = water.lake;
		heading(said.lakes[lake.kind]);
		rows([
			[said.area, n.write('area', lake.areaKm2)],
			[said.depthHere, known('elevation', lake.depthHere)],
			[said.greatestDepth, lake.kind === 'playa' ? undefined : known('elevation', lake.depth)],
			[said.outlet, lake.drains ? said.drains : said.noOutlet]
		]);
	} else if (water?.flow !== undefined && water.flow >= 1) {
		rows([[said.flow, n.write('flow', water.flow)]]);
	}
	if (details.plate) {
		const plate = details.plate;
		heading(said.plate(plate.id));
		rows([
			[said.kind, said.plateKinds[plate.kind]],
			[said.motion, said.motionTowards(plate.speed, plate.heading)],
			[
				said.tectonics,
				plate.uplift === undefined
					? undefined
					: plate.uplift > 0.15
						? said.uplift
						: plate.uplift < -0.15
							? said.subsidence
							: said.quiet
			]
		]);
	}
	if (details.body) {
		const { id, kind, areaKm2 } = details.body;
		heading(kind === 'land' ? said.landmass(id) : said.water(id));
		rows([[said.area, n.write('area', areaKm2)]]);
	}
	return root;
}
