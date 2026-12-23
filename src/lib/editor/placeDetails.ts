import type { PlaceDetails } from './describe.js';
import { ISLAND_ARC, ISLAND_HOTSPOT } from '$world/model/types.js';
import type { IslandOrigin } from '$world/model/types.js';

/** What raised an island, as the details say it. */
export function islandOriginLabel(origin: IslandOrigin): string {
	return origin === ISLAND_HOTSPOT
		? 'Hotspot volcano'
		: origin === ISLAND_ARC
			? 'Island-arc volcano'
			: 'Drowned coastal relief';
}

/**
 * The right-click details as DOM, for a map popup.
 *
 * Built from nodes rather than an HTML string, so nothing in the world - a
 * name a user typed, one day - can be read as markup.
 */
export function renderPlaceDetails(details: PlaceDetails): HTMLElement {
	const root = document.createElement('div');
	root.className = 'place-details';
	root.dataset.testid = 'place-details';

	const heading = (text: string) => {
		const h = document.createElement('h4');
		h.textContent = text;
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
	const n = (value: number | undefined, unit: string, digits = 0) =>
		value === undefined || !Number.isFinite(value) ? undefined : `${value.toFixed(digits)} ${unit}`;

	const latitude = `${Math.abs(details.lat).toFixed(2)}°${details.lat >= 0 ? 'N' : 'S'}`;
	const longitude = `${Math.abs(details.lon).toFixed(2)}°${details.lon >= 0 ? 'E' : 'W'}`;
	heading(`${latitude} ${longitude}`);
	const { here } = details;
	rows([
		['Surface', here.surface === undefined ? undefined : here.surface === 'land' ? 'Land' : 'Sea'],
		['Island', here.island === undefined ? undefined : islandOriginLabel(here.island)],
		['Elevation', n(here.elevation, 'm')],
		['Biome', here.biome],
		['Temperature', n(here.temperature, '°C', 1)],
		[
			'Seasons',
			here.summer !== undefined && here.winter !== undefined
				? `${here.winter.toFixed(0)} to ${here.summer.toFixed(0)} °C`
				: undefined
		],
		['Rainfall', n(here.rainfall, 'mm/yr')],
		['Growing season', n(here.growingMonths, 'months', 1)]
	]);

	if (details.region) {
		const r = details.region;
		heading(`Region ${r.id}`);
		rows([
			['Kind', r.land ? 'Land' : 'Sea'],
			['Biome', r.biome],
			['Mean elevation', n(r.elevation, 'm')],
			['Mean temperature', n(r.temperature, '°C', 1)],
			['Mean rainfall', n(r.rainfall, 'mm/yr')],
			['Area', `${Math.round(r.areaKm2).toLocaleString()} km²`]
		]);
	}
	const water = details.water;
	if (water?.lake) {
		const lake = water.lake;
		heading(
			lake.kind === 'playa'
				? 'Salt flat'
				: lake.kind === 'saline'
					? 'Saline lake, no outlet'
					: 'Freshwater lake'
		);
		rows([
			['Area', `${Math.round(lake.areaKm2).toLocaleString()} km²`],
			['Depth here', n(lake.depthHere, 'm')],
			['Greatest depth', lake.kind === 'playa' ? undefined : n(lake.depth, 'm')],
			['Outlet', lake.drains ? 'Drains to a river' : 'None: water leaves by evaporation']
		]);
	} else if (water?.flow !== undefined && water.flow >= 1) {
		rows([
			[
				'Water flow',
				`${water.flow < 100 ? water.flow.toFixed(0) : Math.round(water.flow).toLocaleString()} m³/s`
			]
		]);
	}
	if (details.plate) {
		const plate = details.plate;
		heading(`Plate ${plate.id}`);
		rows([
			['Kind', plate.kind === 'continental' ? 'Continental' : 'Oceanic'],
			['Motion', `${plate.speed.toFixed(1)} cm/yr towards ${compass(plate.heading)}`],
			[
				'Tectonics',
				plate.uplift === undefined
					? undefined
					: plate.uplift > 0.15
						? 'Uplift (mountain belt or ridge)'
						: plate.uplift < -0.15
							? 'Subsidence (trench or rift)'
							: 'Quiet plate interior'
			]
		]);
	}
	if (details.body) {
		heading(
			details.body.kind === 'land' ? `Landmass ${details.body.id}` : `Water ${details.body.id}`
		);
		rows([['Area', `${Math.round(details.body.areaKm2).toLocaleString()} km²`]]);
	}
	return root;
}

/** A heading in degrees as one of the sixteen compass points. */
function compass(heading: number): string {
	const points = [
		'N',
		'NNE',
		'NE',
		'ENE',
		'E',
		'ESE',
		'SE',
		'SSE',
		'S',
		'SSW',
		'SW',
		'WSW',
		'W',
		'WNW',
		'NW',
		'NNW'
	];
	return points[Math.round(heading / 22.5) % 16]!;
}
