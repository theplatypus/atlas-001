import type { World } from '$world/model/types.js';
import {
	FIELD_BIOME,
	FIELD_DISCHARGE,
	FIELD_GROWING_SEASON,
	FIELD_LAKES,
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	FIELD_TEMPERATURE_SUMMER,
	FIELD_TEMPERATURE_WINTER,
	FIELD_TECTONICS,
	GRAPH_COASTLINE,
	GRAPH_LAKES,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	ISLAND_ARC,
	ISLAND_COASTAL,
	ISLAND_HOTSPOT
} from '$world/model/types.js';
import type { IslandOrigin } from '$world/model/types.js';
import { islandAt, islandOriginAt } from '$world/generation/land.js';
import { pointInRing } from '$world/geometry/geometry.js';
import type { PolygonGeometry, Position } from '$world/geometry/geometry.js';
import type { RegionAttributes } from '$world/generation/steps/regions.js';
import type { CoastlineNodeAttributes } from '$world/generation/steps/coastline.js';
import { biomeById, biomeByIndex } from '$world/biome/biomes.js';
import { plateVelocity } from '$world/generation/steps/plates.js';
import type { PlateAttributes } from '$world/generation/steps/plates.js';
import type { BiomeId } from '$world/biome/biomes.js';
import type { ScalarField } from '$world/fields/scalarField.js';
import type { WorldDetail } from '$world/detail/index.js';
import type { LakeAttributes } from '$world/generation/steps/water.js';
import type { LakeKind } from '$world/generation/water/computeWater.js';
import { REFERENCE_RUNOFF } from '$world/generation/water/computeWater.js';

/** Seconds in a year, to turn a yearly volume into a flow. */
const SECONDS_PER_YEAR = 3.156e7;

/** Kilometres in a degree of arc on an Earth-sized sphere. */
const KM_PER_DEGREE = 111.19;

export interface PlaceDetails {
	lon: number;
	lat: number;
	/** What the fields say at exactly this point. */
	here: {
		/** Land or sea, as shown at the level of detail asked for. */
		surface?: 'land' | 'sea';
		elevation?: number;
		temperature?: number;
		summer?: number;
		winter?: number;
		rainfall?: number;
		/** Months of the year warm enough to grow. */
		growingMonths?: number;
		biome?: string;
		/** What raised the island the point is on, when it is on one. */
		island?: IslandOrigin;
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
	/** Surface water: the lake the point is in, and the water flowing past it. */
	water?: {
		lake?: {
			id: string;
			kind: LakeKind;
			areaKm2: number;
			/** Its deepest water, metres. */
			depth: number;
			/** The water over its bed at this point, metres, at the level of detail asked for. */
			depthHere?: number;
			drains: boolean;
		};
		/** Mean flow past the point, cubic metres a second. */
		flow?: number;
	};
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
export function describePlace(
	world: World,
	lon: number,
	lat: number,
	/**
	 * The detail to read land or sea, lakes, elevation and the region from, at
	 * the level the map is showing, so the details report what is drawn there.
	 * In a lake, the elevation is its water level.
	 */
	shown?: { detail: WorldDetail; level: number }
): PlaceDetails {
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

	const shownLake = shown?.detail.lakeAt(lon, lat, shown.level);
	let depthHere: number | undefined;
	if (shown) {
		const land = shown.detail.isLand(lon, lat, shown.level);
		details.here.surface = land ? 'land' : 'sea';
		const ground = shown.detail.elevation(lon, lat, shown.level);
		details.here.elevation = shownLake?.level ?? ground;
		if (shownLake) depthHere = shownLake.level - ground;
	}
	const shownRegion = shown?.detail.regionAt(lon, lat, shown.level);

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
		if (
			shownRegion !== undefined
				? id !== shownRegion
				: !ring || !candidates.some(([x, y]) => pointInRing(ring, x, y))
		) {
			return;
		}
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

	details.here.island = islandHere(world, lon, lat, details);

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

	// A category and a running total, so both sampled at the cell, not blended.
	const u = (lon - extent.minX) / (extent.maxX - extent.minX);
	const v = (lat - extent.minY) / (extent.maxY - extent.minY);
	const lakes = field(FIELD_LAKES);
	const discharge = field(FIELD_DISCHARGE);
	if (lakes || discharge) {
		details.water = {};
		const stored = lakes ? Math.round(lakes.sampleNormalized(u, v)) - 1 : -1;
		const index = shown ? (shownLake?.index ?? -1) : stored;
		world.graphs.get(GRAPH_LAKES)?.forEachNode((id, raw) => {
			const a = raw as unknown as LakeAttributes;
			if (a.index !== index) return;
			details.water!.lake = {
				id,
				kind: a.kind,
				areaKm2: a.area * KM_PER_DEGREE * KM_PER_DEGREE,
				depth: a.depth,
				...(depthHere === undefined ? {} : { depthHere }),
				drains: a.outflow > 0
			};
		});
		if (discharge && !details.water.lake) {
			// Discharge counts cells of reference runoff; a cell here is this
			// much ground, so the flow is that runoff over that ground.
			const cellKm2 =
				((extent.maxX - extent.minX) / discharge.width) *
				((extent.maxY - extent.minY) / discharge.height) *
				Math.cos((lat * Math.PI) / 180) *
				KM_PER_DEGREE *
				KM_PER_DEGREE;
			const cells = discharge.sampleNormalized(u, v);
			const flow = (cells * (REFERENCE_RUNOFF / 1000) * cellKm2 * 1e6) / SECONDS_PER_YEAR;
			if (flow > 0) details.water.flow = flow;
		}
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
	// A landmass or water body is stored at the stored scale: where the
	// detail shows the other side of the coast, it is not this place's.
	if (
		details.body &&
		details.here.surface &&
		(details.body.kind === 'land') !== (details.here.surface === 'land')
	) {
		details.body = undefined;
	}

	return details;
}

/**
 * The origin of the island under a point. The islands are stored on the
 * height grid, and close-zoom detail can draw a shore a cell out from it, so a
 * point drawn as land beside an island cell, off the mainland, is on that
 * island too. A point drawn as sea is on none.
 */
function islandHere(
	world: World,
	lon: number,
	lat: number,
	details: PlaceDetails
): IslandOrigin | undefined {
	if (details.here.surface === 'sea') return undefined;
	const origin = islandOriginAt(world, lon, lat);
	if (origin !== undefined || details.here.surface !== 'land' || details.region?.land) {
		return origin;
	}
	return ([ISLAND_COASTAL, ISLAND_ARC, ISLAND_HOTSPOT] as const).find((o) =>
		islandAt(world, lon, lat, o)
	);
}
