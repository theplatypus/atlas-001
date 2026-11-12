import type { World } from '$world/model/types.js';
import {
	FIELD_BIOME,
	FIELD_GROWING_SEASON,
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	FIELD_TEMPERATURE_SUMMER,
	FIELD_TEMPERATURE_WINTER,
	FIELD_TECTONICS,
	GRAPH_COASTLINE,
	GRAPH_PLATES,
	GRAPH_REGIONS
} from '$world/model/types.js';
import { pointInRing } from '$world/geometry/geometry.js';
import type { PolygonGeometry, Position } from '$world/geometry/geometry.js';
import type { RegionAttributes } from '$world/generation/steps/regions.js';
import type { CoastlineNodeAttributes } from '$world/generation/steps/coastline.js';
import { biomeById, biomeByIndex } from '$world/biome/biomes.js';
import { plateVelocity } from '$world/generation/steps/plates.js';
import type { PlateAttributes } from '$world/generation/steps/plates.js';
import type { BiomeId } from '$world/biome/biomes.js';
import type { ScalarField } from '$world/fields/scalarField.js';

/** Kilometres in a degree of arc on an Earth-sized sphere. */
const KM_PER_DEGREE = 111.19;

export interface PlaceDetails {
	lon: number;
	lat: number;
	/** What the fields say at exactly this point. */
	here: {
		elevation?: number;
		temperature?: number;
		summer?: number;
		winter?: number;
		rainfall?: number;
		/** Months of the year warm enough to grow. */
		growingMonths?: number;
		biome?: string;
	};
	/** The region the point falls in, and its averages. */
	region?: {
		id: string;
		land: boolean;
		biome?: string;
		elevation?: number;
		temperature?: number;
		rainfall?: number;
		areaKm2: number;
	};
	/** The landmass or body of water the point falls in. */
	body?: { id: string; kind: 'land' | 'water'; areaKm2: number };
	/** The tectonic plate under the point, and how it moves here. */
	plate?: {
		id: string;
		kind: 'continental' | 'oceanic';
		/** cm per year, and degrees clockwise from north. */
		speed: number;
		heading: number;
		/** Uplift from the plate boundaries, -1 to 1. */
		uplift?: number;
	};
}

/**
 * Everything the world knows about one place, for the right-click details.
 *
 * Read from the world's data, not from what happens to be drawn: the region is
 * found by its polygon even when regions are hidden or transparent, and the
 * fields are sampled where the cursor is rather than at a cell centre.
 */
export function describePlace(world: World, lon: number, lat: number): PlaceDetails {
	const field = (id: string): ScalarField | undefined => world.fields.get(id);
	const at = (id: string): number | undefined => {
		const f = field(id);
		return f ? f.sample(lon, lat) : undefined;
	};
	const { extent } = world.metadata;
	const biomeField = field(FIELD_BIOME);
	const growing = at(FIELD_GROWING_SEASON);

	const details: PlaceDetails = {
		lon,
		lat,
		here: {
			elevation: at(FIELD_HEIGHT),
			temperature: at(FIELD_TEMPERATURE),
			summer: at(FIELD_TEMPERATURE_SUMMER),
			winter: at(FIELD_TEMPERATURE_WINTER),
			rainfall: at(FIELD_MOISTURE),
			growingMonths: growing === undefined ? undefined : growing * 12,
			// A category, so sampled rather than interpolated.
			biome: biomeField
				? biomeByIndex(
						biomeField.sampleNormalized(
							(lon - extent.minX) / (extent.maxX - extent.minX),
							(lat - extent.minY) / (extent.maxY - extent.minY)
						)
					).label
				: undefined
		}
	};

	// Region rings run continuously across the antimeridian, so on a planet the
	// point is also tried a world to either side.
	const candidates: Position[] = [
		[lon, lat],
		[lon + 360, lat],
		[lon - 360, lat]
	];
	const regions = world.graphs.get(GRAPH_REGIONS);
	regions?.forEachNode((id, raw) => {
		if (details.region) return;
		const a = raw as unknown as RegionAttributes;
		const polygon = world.geometries.get(a.geometryId) as PolygonGeometry | undefined;
		const ring = polygon?.coordinates[0];
		if (!ring || !candidates.some(([x, y]) => pointInRing(ring, x, y))) return;
		details.region = {
			id,
			land: a.land === true,
			biome: a.biome ? biomeById(a.biome as BiomeId).label : undefined,
			elevation: a.elevation?.mean,
			temperature: a.temperatureMean,
			rainfall: a.moistureMean,
			areaKm2: a.surfaceArea * KM_PER_DEGREE * KM_PER_DEGREE
		};
	});

	const plateId = details.region
		? (regions?.getNodeAttribute(details.region.id, 'plate') as string | undefined)
		: undefined;
	const plates = world.graphs.get(GRAPH_PLATES);
	if (plateId && plates?.hasNode(plateId)) {
		const plate = plates.getNodeAttributes(plateId) as unknown as PlateAttributes;
		const [east, north] = plateVelocity(plate, lon, lat);
		const tectonics = field(FIELD_TECTONICS);
		details.plate = {
			id: plateId,
			kind: plate.kind,
			speed: Math.hypot(east, north),
			heading: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360,
			uplift: tectonics?.sample(lon, lat)
		};
	}

	world.graphs.get(GRAPH_COASTLINE)?.forEachNode((id, raw) => {
		if (details.body) return;
		const a = raw as unknown as CoastlineNodeAttributes;
		const polygon = world.geometries.get(a.geometryId) as PolygonGeometry | undefined;
		if (!polygon) return;
		const [outer, ...holes] = polygon.coordinates;
		if (!outer || !pointInRing(outer, lon, lat)) return;
		if (holes.some((hole) => pointInRing(hole, lon, lat))) return;
		details.body = { id, kind: a.kind, areaKm2: a.area * KM_PER_DEGREE * KM_PER_DEGREE };
	});

	return details;
}
