import type { StepId } from '$world/model/ids.js';

/**
 * What the map shows: the layers menu's choices, as one value.
 *
 * Display preferences - flat or globe, how finely things are drawn - are not
 * part of it: they are how the user likes to look, not what they are looking
 * at, so no view changes them.
 */
export interface MapViewSettings {
	fieldLayer:
		| 'none'
		| 'elevation'
		| 'temperature'
		| 'summer'
		| 'winter'
		| 'growingSeason'
		| 'moisture'
		| 'biomes'
		| 'tectonics'
		| 'sediment'
		| 'deltaLand';
	baseLayer: 'plain' | 'land' | 'plate' | 'debug';
	hillshade: boolean;
	showRegions: boolean;
	showRivers: boolean;
	showLakes: boolean;
	showCoastline: boolean;
	showContours: boolean;
	showPlates: boolean;
	/** Hotspots, their tracks and the sutures of the older plates. */
	showIntraplate: boolean;
	showSeaIce: boolean;
	showAdjacency: boolean;
	handles: 'regions' | 'rivers' | 'plates' | 'hotspots' | 'skeleton' | 'none';
	/** Which graph the inspector shows. */
	graphMode: 'regions' | 'rivers';
}

/** The world as a map: what a new world opens on. */
export const DEFAULT_VIEW: MapViewSettings = {
	fieldLayer: 'elevation',
	baseLayer: 'plain',
	hillshade: true,
	showRegions: false,
	showRivers: true,
	showLakes: true,
	showCoastline: true,
	showContours: true,
	showPlates: false,
	showIntraplate: false,
	showSeaIce: true,
	showAdjacency: false,
	handles: 'none',
	graphMode: 'regions'
};

/** Shown while working on the regions: their borders, without the water over them. */
const REGIONS_AT_WORK: Partial<MapViewSettings> = {
	showRegions: true,
	handles: 'regions',
	showContours: false,
	showRivers: false,
	showLakes: false
};

/** Shown while working on the hotspots: them as handles, over the plates that carry their tracks. */
const HOTSPOTS_AT_WORK: Partial<MapViewSettings> = {
	showIntraplate: true,
	showPlates: true,
	handles: 'hotspots',
	showContours: false,
	showRivers: false,
	showLakes: false
};

/**
 * What each pipeline stage is about, as changes from the default view: its
 * own output shown, the handles that edit it offered, and whatever would
 * hide it taken away.
 */
export const STEP_VIEWS: Partial<Record<StepId, Partial<MapViewSettings>>> = {
	controlPoints: { ...REGIONS_AT_WORK },
	regions: { ...REGIONS_AT_WORK, baseLayer: 'debug' },
	landMask: { ...REGIONS_AT_WORK, baseLayer: 'land', fieldLayer: 'none' },
	plates: {
		...REGIONS_AT_WORK,
		baseLayer: 'plate',
		showPlates: true,
		handles: 'plates'
	},
	tectonics: {
		fieldLayer: 'tectonics',
		showPlates: true,
		handles: 'plates',
		showContours: false,
		showRivers: false,
		showLakes: false
	},
	hotspots: { ...HOTSPOTS_AT_WORK },
	intraplate: { ...HOTSPOTS_AT_WORK },
	skeleton: { hillshade: true, handles: 'skeleton', showContours: false },
	height: { showRivers: false, showLakes: false },
	coastline: { showContours: false, showRivers: false, showLakes: false },
	relief: { showContours: false, showRivers: false, showLakes: false },
	flow: { showContours: false },
	climate: { fieldLayer: 'temperature', showContours: false, showRivers: false, showLakes: false },
	water: { fieldLayer: 'moisture', showContours: false, graphMode: 'rivers' },
	rivers: { showContours: false, handles: 'rivers', graphMode: 'rivers' },
	biomes: { fieldLayer: 'biomes', showContours: false },
	biomeMap: { fieldLayer: 'biomes', showContours: false }
};

/** The view for a stage: the default, changed as the stage asks. */
export function viewForStep(stepId: StepId): MapViewSettings {
	return { ...DEFAULT_VIEW, ...(STEP_VIEWS[stepId] ?? {}) };
}
