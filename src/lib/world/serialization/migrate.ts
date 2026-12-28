import { FieldStore } from '../fields/fieldStore.js';
import { GeometryStore } from '../geometry/geometryStore.js';
import { GraphStore } from '../graph/graphStore.js';
import type { WorldEditKind } from '../model/edits.js';
import { GLOBE_EXTENT, onCubeSphere } from '../model/planetGrid.js';
import type { World } from '../model/types.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_SKELETON,
	clampInsideExtent,
	GRAPH_CONTROL_POINTS,
	spansGlobe
} from '../model/types.js';
import { invalidateDownstream } from '../pipeline/pipeline.js';

const SKELETON_STEP = 'skeleton';

/**
 * The physical processes that came later, per stage, as a world saved before
 * them regenerates: rain that ignores the water the air has left, evaporation
 * from the mean temperature, ice and erosion that ignore the climate, no
 * sediment, and every cell draining to one neighbour.
 */
export const BEFORE_PHYSICAL_PROCESSES: Readonly<
	Record<string, Readonly<Record<string, unknown>>>
> = {
	climate: { conserveMoisture: false, recycling: 0.5, evaporationModel: 'mean' },
	skeleton: { snowline: 'latitude', rainErosion: 0 },
	height: { deposition: 0 },
	flow: { diffuseFlow: 0, channelArea: 0.3 }
};

/** How rivers bent in a world saved before their bends were measured along the ground. */
export const BEFORE_GROUND_MEANDERS = { rivers: { meandersOnGround: false } } as const;

/**
 * Fills in what a loaded world was saved without, in place, so that it
 * regenerates as it was made rather than with the defaults of parameters,
 * stages and counters that came after it. Every reader calls it, whichever
 * format the world was saved in.
 *
 * Returns whether it was a planet saved before planets reached their poles,
 * which is upgraded instead: see `reachPoles`.
 */
export function migrateLoaded(world: World): boolean {
	const { metadata, pipeline } = world;
	// Control points were thrown as darts before the Poisson-disc sampler: they
	// stay where they are when they regenerate, and edits still find them.
	const pointParams = pipeline?.stepParams?.controlPoints;
	if (pointParams) pointParams.sampler ??= 'dart';
	if (pipeline?.stepParams) {
		// What a planet's regions were cut on, while the flat map was a choice.
		delete pipeline.stepParams.regions?.diagram;
		// Rivers bent in degrees, more sharply towards the poles: they still do.
		pipeline.stepParams.rivers = {
			...BEFORE_GROUND_MEANDERS.rivers,
			...(pipeline.stepParams.rivers ?? {})
		};
	}
	// Erosion, glaciation and intra-plate relief came later: a world saved
	// before them regenerates as it was made, rather than taking the new
	// defaults.
	const heightParams = pipeline?.stepParams?.height;
	// Erosion and glaciation have been the skeleton's since it came: only
	// a world saved before it can have gone without them.
	const beforeSkeleton = !pipeline?.stepParams?.[SKELETON_STEP];
	for (const key of ['erosion', 'glaciation', 'hotspotRelief', 'ancientRelief']) {
		if (key === 'erosion' || key === 'glaciation') {
			if (!beforeSkeleton) continue;
		}
		if (heightParams && !(key in heightParams)) heightParams[key] = 0;
	}
	// So did volcanic islands: off, so seamounts stay under the sea.
	if (heightParams && !('hotspotIslands' in heightParams)) heightParams.hotspotIslands = false;
	// And keeping land off the edges: off, so the headlands and islands the
	// frame cuts regenerate as they were.
	if (heightParams && !('islandsOffEdges' in heightParams)) heightParams.islandsOffEdges = false;
	// Hotspots were placed by the intra-plate stage, which held their count.
	// They have a stage of their own now; the count moves to it.
	const intraplateParams = pipeline?.stepParams?.intraplate;
	if (pipeline?.stepParams && intraplateParams && 'hotspotCount' in intraplateParams) {
		pipeline.stepParams.hotspots ??= { count: intraplateParams.hotspotCount };
		delete intraplateParams.hotspotCount;
	}
	// Erosion and glaciation belong to the relief skeleton now, which cuts
	// the valleys and carves the troughs: they move to it.
	if (pipeline?.stepParams && heightParams) {
		const moved: Record<string, unknown> = {};
		for (const key of ['erosion', 'glaciation']) {
			if (key in heightParams) {
				moved[key] = heightParams[key];
				delete heightParams[key];
			}
		}
		if (Object.keys(moved).length > 0) {
			pipeline.stepParams[SKELETON_STEP] = {
				...(pipeline.stepParams[SKELETON_STEP] ?? {}),
				...moved
			};
		}
	}
	// So did the physical processes: a world saved without one has it off.
	for (const [step, values] of Object.entries(BEFORE_PHYSICAL_PROCESSES)) {
		// A world saved before a whole stage has no parameters for it at all.
		if (pipeline?.stepParams) {
			pipeline.stepParams[step] = { ...values, ...(pipeline.stepParams[step] ?? {}) };
		}
	}
	// Hotspots added by hand came later too: their ids start from 0.
	if (metadata?.counters) metadata.counters.manualHotspot ??= 0;
	// A world saved before the skeleton existed has none: it is made on
	// the next run, and everything built on it is made again after it.
	if (pipeline && !pipeline.artifacts[ARTIFACT_SKELETON]) {
		pipeline.artifacts[ARTIFACT_SKELETON] = {
			id: ARTIFACT_SKELETON,
			state: 'missing',
			producedBy: SKELETON_STEP
		};
		invalidateDownstream(world, ARTIFACT_SKELETON);
	}
	// The extent tells, and not the fields, since a recipe has none.
	const { extent } = metadata;
	if (!spansGlobe(extent) || onCubeSphere(extent)) return false;
	reachPoles(world);
	return true;
}

/** Edits that name a cell of the grid the world was made on. */
const NAMING_CELLS: ReadonlySet<WorldEditKind> = new Set([
	'moveRiverNode',
	'moveSkeletonAnchor',
	'removeValley'
]);

/**
 * Widens a planet that stopped short of its poles, in place. Its control
 * points stay as they are, whether kept or made again, and with them the names
 * of its regions and plates; everything after them is to be made again.
 */
function reachPoles(world: World): void {
	const { metadata, pipeline } = world;
	const { extent } = metadata;
	for (const edit of world.edits) {
		// A name of the old grid can be another place's on the new one.
		if (NAMING_CELLS.has(edit.kind)) edit.lost = true;
		// What was put beyond the old limit was held at it, and stays there.
		if ('x' in edit && !edit.lost) [edit.x, edit.y] = clampInsideExtent(extent, edit.x, edit.y);
	}
	pipeline.stepParams.controlPoints = {
		...(pipeline.stepParams.controlPoints ?? {}),
		latitudeLimit: Math.max(-extent.minY, extent.maxY)
	};
	metadata.extent = { ...GLOBE_EXTENT };

	const points = world.graphs.get(GRAPH_CONTROL_POINTS);
	world.graphs = new GraphStore();
	if (points) world.graphs.set(GRAPH_CONTROL_POINTS, points);
	world.fields = new FieldStore();
	world.geometries = new GeometryStore();
	for (const artifact of Object.values(pipeline.artifacts)) {
		if (artifact.id === ARTIFACT_CONTROL_POINTS) continue;
		artifact.state = 'missing';
		delete artifact.error;
		if (artifact.producedBy) delete pipeline.provenance[artifact.producedBy];
	}
}
