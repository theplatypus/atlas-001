import type { GroupId, TopicId } from '$editor/paramLayout.js';
import type { GeometryDetail } from '$editor/geometryDetail.js';
import type { ArtifactState } from '$world/model/types.js';
import { numbersFor } from './numbers.js';
import type { LanguageId, Numbers, UnitWords } from './numbers.js';
import { englishWorld } from './worldTexts.js';
import type { WorldTexts } from './worldTexts.js';

const units: UnitWords = {
	squareKilometres: 'km²',
	cubicMetresPerSecond: 'm³/s',
	perKilometre: '/km',
	cells: 'cells',
	squareDegrees: 'deg²',
	millionYears: 'Myr',
	heatExchange: 'W/m²/K',
	mapSlope: 'm/unit'
};

const n: Numbers = numbersFor('en', units);

const topics: Record<TopicId, string> = {
	land: 'Land & sea',
	plates: 'Plates & mountains',
	volcanoes: 'Volcanoes & islands',
	terrain: 'Terrain texture',
	valleys: 'Valleys & erosion',
	rivers: 'Rivers & lakes',
	climate: 'Climate',
	biomes: 'Biomes',
	drawing: 'Map drawing',
	quality: 'Quality'
};

const groups: Record<GroupId, string> = {
	continentNoise: 'Continent noise',
	regions: 'Regions',
	ancientRanges: 'Ancient ranges',
	coasts: 'Coasts & sea floor',
	terrainNoise: 'Terrain noise',
	planet: 'Planet',
	temperature: 'Temperature',
	rain: 'Rain',
	seasons: 'Seasons'
};

const states: Record<ArtifactState, string> = {
	valid: 'valid',
	dirty: 'dirty',
	missing: 'missing',
	computing: 'computing',
	error: 'error',
	overridden: 'overridden'
};

const detail: Record<GeometryDetail | 'custom', string> = {
	fine: 'Fine',
	standard: 'Standard',
	coarse: 'Coarse',
	custom: 'Custom'
};

/**
 * Every English text of the interface, but those the world declares, which
 * `world` gives. A text that holds a value is a function. No text names a
 * unit: `numbers` writes the values with theirs.
 *
 * Other languages have this object's type, so a text missing from one of them
 * does not compile.
 */
export const en = {
	id: 'en' as LanguageId,
	numbers: n,
	world: englishWorld as WorldTexts,
	topics,
	groups,
	states,
	detail,

	/** Words the world stores in its entities. Unknown ones are shown as they are. */
	attribute: (key: string): string => key,
	word: (stored: string): string => stored,
	/** What a stage counted, to go after a number. */
	counted: ((key) => key) as (key: string, count: number) => string,

	language: {
		label: 'Language',
		failed: 'The language could not be loaded. Check the connection and try again.'
	},
	preferences: {
		title: 'Preferences',
		detail: 'Map detail',
		detailHint:
			'How finely coastlines, relief, biomes, rivers and borders are drawn. Finer is smoother, and heavier for your computer. Kept for the worlds you generate; a file you open keeps its own.'
	},
	welcome: {
		intro:
			'Continents, plates, mountains, climate, rivers and biomes, generated from a seed and editable as you go.',
		size: 'Size',
		generate: 'Generate a world',
		hint: 'From a random seed. To pick your own, use the World panel.',
		crashed:
			'The browser closed this page while it was working on a large world, most likely for lack of memory. Large worlds now start from a coarser grid.',
		crashedCoarse:
			'The browser closed this page while it was working on a large world, most likely for lack of memory. Try a smaller size.'
	},
	worldPanel: {
		title: 'World',
		seed: 'Seed',
		random: 'Generate a world from a random seed',
		size: 'Size',
		generate: 'Generate new world',
		help: 'Runs the whole pipeline on this seed.',
		helpKept: 'The world on the map now is kept.',
		import: 'Import'
	},
	exportMenu: {
		title: 'Export',
		world: 'World file',
		recipe: 'Recipe',
		recipeHint:
			'Only the seed, parameters and edits: a small file to share, regenerated when it is opened',
		image: 'Map image',
		imageScale: 'Resolution of the map image',
		times: (times: number) => (times === 1 ? 'As on screen' : `${n.plain(times)}x sharper`),
		imageHint: 'The map as it is now, without handles, selection, pin or ruler.',
		heightmap: 'Heightmap',
		heightmapSize: 'Size of the heightmap',
		pixels: (width: number, height: number) => `${n.field(width, 0)} x ${n.field(height, 0)}`,
		flattenSea: 'Flatten the sea',
		heightmapHint:
			'The whole world’s elevation in 16-bit grey, for game engines, 3D tools and GIS. Its lowest and highest elevation are in the file’s name.',
		makingImage: 'Drawing the image…',
		makingHeightmap: 'Making the heightmap…',
		cancel: 'Cancel'
	},
	/** Worlds saved in the browser. */
	savedWorlds: {
		continue: 'Continue',
		recent: 'Recent worlds',
		others: 'Other recent worlds',
		states: { saved: 'Saved', saving: 'Saving…', unsaved: 'Not saved yet' },
		cannotSave: 'Cannot be saved here',
		onMap: 'On the map',
		open: (seed: string) => `Open world "${seed}"`,
		remove: 'Remove from this browser',
		removeWorld: (seed: string) => `Remove world "${seed}" from this browser`,
		customSize: (width: string, height: string) => `Custom (${width} x ${height})`,
		kept: (seed: string) => `World "${seed}" was kept.`,
		goBack: 'Go back to it',
		confirmLoss:
			'This browser cannot save worlds, and there are edits that were not exported. Replace the world and lose them?',
		problems: {
			full: 'This browser has no room left to save worlds. Export the ones you want to keep.',
			refused: 'This browser cannot save worlds. Export the ones you want to keep.'
		}
	},
	size: {
		custom: 'Custom…',
		width: 'Width',
		height: 'Height',
		latitude: 'Centre lat',
		longitude: 'Centre lon'
	},
	/** The grid of the next world. */
	grid: {
		label: 'Grid',
		unit: 'cells',
		finer: 'Finer grid',
		coarser: 'Coarser grid',
		hint: 'Cells along the longer side of the world. More cells show finer coasts and relief, and take more time and memory. The same seed, size and grid always give the same world.',
		lowered: {
			device: (usual: number) =>
				`Suited to this device. ${n.field(usual, 0)} is usual for this size.`,
			crash: (usual: number) =>
				`Lowered after a crash in this browser. ${n.field(usual, 0)} is usual for this size.`
		}
	},
	page: {
		hideLeft: 'Hide the world and pipeline panel',
		showLeft: 'Show the world and pipeline panel',
		hideRight: 'Hide the graph inspector',
		showRight: 'Show the graph inspector'
	},
	params: {
		title: 'Parameters',
		search: 'Search parameters',
		searchHint: 'Search parameters  ( / )',
		noMatch: (query: string) => `No parameter matches “${query}”.`,
		changedCount: (count: number) => `${n.plain(count)} changed`,
		about: (label: string) => `About ${label}`,
		resetTopic: 'Reset topic',
		detail: 'Detail',
		detailHelp:
			'Sets the line simplifications, river smoothing and region border points at once; changing one shows Custom.',
		more: (count: number) => `More (${n.plain(count)})`,
		openWiki: 'Open in the wiki',
		changed: 'Changed',
		changedHint: 'Changed from its default',
		reset: (label: string) => `Reset ${label} to its default`,
		resetHint: 'Reset to the default',
		default: 'Default',
		on: 'on',
		off: 'off'
	},
	pipeline: {
		title: 'Pipeline',
		runStale: 'Run stale',
		progress: 'World generation',
		stages: 'Stages',
		stageState: (stage: string, state: string) => `${stage}: ${state}`,
		inputs: 'Inputs',
		outputs: 'Outputs',
		seedNamespace: 'Seed namespace',
		duration: 'Duration',
		entities: 'Entities',
		paramsHash: 'Params hash',
		generated: 'Generated',
		ran: 'Ran',
		parameters: 'Parameters',
		regenerate: 'Regenerate stage',
		downstream: '+ downstream',
		auto: 'Auto-regenerate after edits',
		autoHint:
			'When off, an edit only marks the stages after it dirty; the map keeps the previous result until you regenerate.'
	},
	wiki: {
		title: 'Parameter wiki',
		contents: 'Wiki contents',
		topic: 'Topic',
		close: 'Close the wiki',
		failed: (cause: string) => `The page could not be loaded: ${cause}`,
		loading: 'Loading…',
		untranslated: 'This page is not translated yet.',
		unwritten: 'This page has not been written yet.',
		unknownParam: (id: string) => `Unknown parameter ${id}`,
		missingImage: (name: string) => `Missing image ${name}`,
		numberFacts: (range: string, fallback: string, log: boolean) =>
			`${range}, default ${fallback}${log ? ' · logarithmic slider' : ''}`,
		choiceFacts: (options: string) => `One of: ${options}`,
		defaultOption: (option: string) => `${option} (default)`,
		onByDefault: 'On by default',
		offByDefault: 'Off by default',
		textFacts: (fallback: string) => `Default: “${fallback}”`
	},
	layers: {
		toggle: 'Choose what the map shows',
		title: 'Map layers',
		map: 'Map',
		maps: {
			elevation: 'Relief',
			biomes: 'Biomes',
			temperature: 'Temperature',
			moisture: 'Moisture',
			growingSeason: 'Growing season',
			tectonics: 'Tectonic uplift',
			sediment: 'Sediment',
			deltaLand: 'Delta land',
			none: 'Blank'
		},
		season: 'Season',
		seasons: { temperature: 'Annual', summer: 'Warmest month', winter: 'Coldest month' },
		sedimentNote: 'Thickness of the rock laid down again after erosion.',
		deltaLand: 'Land rivers built out into the sea.',
		noDeltaLand: 'None: deposition is off, or this world has not been generated with it.',
		biomesByRegion: 'Biomes follow region borders.',
		biomesByCell: 'Biomes follow the climate, cell by cell.',
		biomesWhere: 'Set under Pipeline › Biomes › Biome borders.',
		hillshade: 'Shade the relief',
		regions: 'Regions',
		tintBy: 'Tint regions by',
		tints: { plain: 'None', land: 'Land / sea', plate: 'Plates', debug: 'Debug' },
		borders: 'Borders and selection',
		onTop: 'On top',
		coastline: 'Coastline',
		rivers: 'Rivers',
		lakes: 'Lakes',
		contours: 'Contours',
		seaIce: 'Sea ice',
		plates: 'Plate boundaries',
		intraplate: 'Hotspots and sutures',
		adjacency: 'Adjacency links',
		contourInterval: 'Contours every',
		contourStyle: 'Contour style',
		contourPlain: 'Plain',
		contourIlluminated: 'Illuminated',
		contourLabels: 'Contour heights',
		handles: 'Handles',
		handlesToDrag: 'Handles to drag',
		handleKinds: {
			regions: { label: 'Regions', title: 'Control points: drag to reshape regions' },
			rivers: { label: 'Rivers', title: 'River nodes: drag to bend rivers' },
			plates: {
				label: 'Plates',
				title: 'Motion arrows: drag a tip to change how a plate moves'
			},
			hotspots: {
				label: 'Hotspots',
				title: 'Hotspots: drag to move, shift-click to add, click to inspect'
			},
			skeleton: {
				label: 'Skeleton',
				title: 'Ridges and valleys: drag an anchor to move it, and the terrain follows'
			},
			none: { label: 'None', title: 'No handles: the map is only for looking and selecting' }
		},
		display: 'Display',
		shape: 'Shape',
		flat: 'Flat map',
		globe: 'Globe',
		relief3d: '3D relief'
	},
	map: {
		regionsStale: 'Regions are out of date — cells no longer match the control points.',
		regenerate: 'Regenerate',
		pin: 'Drag to explore; close the details to remove',
		ruler: 'Measure a distance',
		/** `step`: what it would undo, if anything. */
		undo: (step: string | null) => (step === null ? 'Undo' : `Undo: ${step}`),
		redo: (step: string | null) => (step === null ? 'Redo' : `Redo: ${step}`),
		/** The map library's own texts. */
		title: 'Map',
		zoomIn: 'Zoom in',
		zoomOut: 'Zoom out',
		resetBearing: 'Drag to rotate map, click to reset north',
		closePopup: 'Close popup'
	},
	place: {
		surface: 'Surface',
		land: 'Land',
		sea: 'Sea',
		island: 'Island',
		hotspotVolcano: 'Hotspot volcano',
		arcVolcano: 'Island-arc volcano',
		coastalIsland: 'Drowned coastal relief',
		elevation: 'Elevation',
		biome: 'Biome',
		temperature: 'Temperature',
		seasons: 'Seasons',
		rainfall: 'Rainfall',
		growingSeason: 'Growing season',
		region: (id: string) => `Region ${id}`,
		kind: 'Kind',
		meanElevation: 'Mean elevation',
		meanTemperature: 'Mean temperature',
		meanRainfall: 'Mean rainfall',
		area: 'Area',
		lakes: {
			playa: 'Salt flat',
			saline: 'Saline lake, no outlet',
			fresh: 'Freshwater lake'
		},
		depthHere: 'Depth here',
		greatestDepth: 'Greatest depth',
		outlet: 'Outlet',
		drains: 'Drains to a river',
		noOutlet: 'None: water leaves by evaporation',
		flow: 'Water flow',
		plate: (id: string) => `Plate ${id}`,
		plateKinds: { continental: 'Continental', oceanic: 'Oceanic' },
		motion: 'Motion',
		motionTowards: (speed: number, heading: number) =>
			`${n.write('plateSpeed', speed)} towards ${n.compass(heading)}`,
		tectonics: 'Tectonics',
		uplift: 'Uplift (mountain belt or ridge)',
		subsidence: 'Subsidence (trench or rift)',
		quiet: 'Quiet plate interior',
		landmass: (id: string) => `Landmass ${id}`,
		water: (id: string) => `Water ${id}`
	},
	inspector: {
		title: 'Graph inspector',
		graph: 'Graph',
		regions: 'Regions',
		rivers: 'Rivers',
		riverNodes: 'River nodes',
		segments: 'Segments',
		sources: 'Sources',
		confluences: 'Confluences',
		mouths: 'Mouths',
		dryEnds: 'Dry ends',
		deltas: 'Deltas',
		lakes: 'Lakes',
		maxOrder: 'Max order',
		noRivers: 'Run the river stage to build the network.',
		riversHint:
			'Click a river on the map. Its path to the sea is highlighted, and you can walk the graph upstream or downstream from here.',
		segment: 'Segment',
		from: 'from',
		to: 'to',
		order: 'order',
		length: 'length',
		drop: 'drop',
		slope: 'slope',
		discharge: 'discharge proxy',
		pathToSea: 'Path to the sea',
		segmentsDownstream: (count: number) =>
			`${n.plain(count)} ${n.plural(count, 'segment', 'segments')} downstream`,
		upstream: 'Upstream',
		downstream: 'Downstream',
		regionNodes: 'Region nodes',
		regionEdges: 'Region edges',
		controlPoints: 'Control points',
		geometries: 'Geometries',
		manualEdits: 'Manual edits',
		hotspotsHint: 'Click a hotspot on the map. Shift-click adds one; drag one to move it.',
		skeletonHint: 'Click a valley or a ridge on the map. Drag an anchor to move it.',
		regionsHint:
			'Click a region or a control point on the map. Shift-click adds a point; drag a point to move it.',
		plate: 'Plate',
		kind: 'kind',
		plateRegions: 'regions',
		land: 'land',
		motion: 'motion',
		motionTowards: (speed: number, heading: number, edited: boolean) =>
			`${n.write('plateSpeed', speed)} towards ${n.write('angle', heading)}${edited ? ' (set by hand)' : ''}`,
		speed: 'Speed',
		heading: 'Heading',
		setMotion: 'Set motion',
		motionHint: "Or drag the tip of the plate's arrow on the map, with plate boundaries shown.",
		hotspot: 'Hotspot',
		position: 'position',
		addedByHand: '(added by hand)',
		movedByHand: '(moved by hand)',
		plateOf: 'plate',
		under: 'under',
		underLand: 'land',
		underIsland: 'sea, rising into an island',
		underSeamount: 'sea, a seamount',
		track: 'track',
		volcanoes: 'volcanoes',
		noTrack: 'not traced yet: regenerate the intra-plate relief',
		removeHotspot: 'Remove hotspot',
		moveHotspotHint: 'Drag it on the map, with hotspot handles shown, to move it.',
		valley: 'Valley',
		drains: 'drains',
		bed: 'bed',
		bedHeights: (mouth: number, head: number) =>
			`${n.write('elevation', mouth)} at its mouth, ${n.write('elevation', head)} at its head`,
		ice: 'ice',
		glacial: (percent: number) => `glaciers carved it (${n.write('percent', percent)} at most)`,
		notGlacial: 'none: water cut it',
		joins: 'joins',
		joinsNothing: 'nothing: it leaves the mountains here',
		tributaries: 'tributaries',
		tributaryCount: (direct: number, upstream: number) =>
			n.plain(direct) + (upstream > direct ? `, ${n.plain(upstream)} valleys upstream in all` : ''),
		edited: 'edited',
		anchorMoved: 'an anchor was moved by hand',
		removeValley: 'Remove valley',
		removeValleyHint: (upstream: number) =>
			`Removing it takes ${
				upstream === 0
					? 'no other valley'
					: upstream === 1
						? 'the valley upstream of it'
						: `the ${n.plain(upstream)} valleys upstream of it`
			} with it, and leaves the high ground where it ran.`,
		ridge: 'Ridge',
		crest: 'crest',
		crestHeights: (highest: number, lowest: number) =>
			`${n.write('elevation', highest)} at its highest, ${n.write('elevation', lowest)} at its lowest`,
		moveRidgeHint: 'Drag its anchors on the map, with skeleton handles shown, to move it.',
		controlPoint: 'Control point',
		lock: 'Lock',
		unlock: 'Unlock',
		removePoint: 'Remove point',
		region: 'Region',
		degree: 'degree',
		elevation: 'Elevation',
		min: 'min',
		mean: 'mean',
		max: 'max',
		climate: 'Climate',
		temperature: 'temperature',
		rainfall: 'rainfall',
		biome: 'biome',
		setToOcean: 'Set to ocean',
		setToLand: 'Set to land',
		adjacentNodes: 'Adjacent nodes',
		neighbour: (area: number, distance: number) =>
			`area ${n.decimal(area, 2)} · d ${n.decimal(distance, 2)}`
	},
	status: {
		empty: 'No world yet: generate one to begin.',
		newWorld: (seed: string) => `New world from seed "${seed}" — generating…`,
		stageRan: (stage: string, counts: string, ms: number, replayed: number) =>
			`${stage}: ${counts || 'done'} in ${n.write('duration', ms)}` +
			(replayed > 0 ? ` (${n.plain(replayed)} edits replayed)` : ''),
		regenerated: (stages: number, ms: number) =>
			`Regenerated ${n.plain(stages)} stage(s) in ${n.write('duration', ms)}.`,
		computed: (stages: number, ms: number) =>
			`Computed ${n.plain(stages)} stage(s) in ${n.write('duration', ms)}.`,
		upToDate: 'Everything is already up to date.',
		imageSaved: (width: number, height: number) =>
			`Saved the map as an image of ${n.field(width, 0)} x ${n.field(height, 0)} pixels.`,
		imageSmaller: (width: number, height: number) =>
			`Saved the map as an image of ${n.field(width, 0)} x ${n.field(height, 0)} pixels, the largest this device can draw.`,
		heightmapSaved: (min: number, max: number) =>
			`Saved the heightmap: black is ${n.write('elevation', min)}, white is ${n.write('elevation', max)}.`,
		heightmapCancelled: 'Heightmap cancelled.',
		heightmapStopped: 'The world changed while its heightmap was made, so no heightmap was saved.',
		paramSet: (stage: string, param: string, value: string) => `${stage}: ${param} = ${value}`,
		detailSet: (level: string) => `Geometry detail: ${level.toLowerCase()}.`,
		topicReset: (topic: string, count: number) => `${topic}: ${n.plain(count)} parameter(s) reset.`,
		riverNodeMoved: (id: string) => `Moved river node ${id}.`,
		plateMotion: (id: string, speed: number, heading: number) =>
			`${id} set to ${n.write('plateSpeed', speed)} towards ${n.write('angle', heading)}.`,
		moved: (id: string) => `Moved ${id}.`,
		added: (id: string) => `Added ${id}.`,
		removed: (id: string) => `Removed ${id}.`,
		valleyRemoved: (id: string) => `Removed ${id} and the valleys upstream of it.`,
		locked: (id: string) => `${id} locked.`,
		unlocked: (id: string) => `${id} unlocked.`,
		setToLand: (id: string) => `${id} set to land.`,
		setToOcean: (id: string) => `${id} set to ocean.`,
		undoing: (step: string) => `Undoing: ${step}…`,
		undone: (step: string) => `Undone: ${step}.`,
		redoing: (step: string) => `Redoing: ${step}…`,
		redone: (step: string) => `Redone: ${step}.`,
		loadingRecipe: (name: string) => `Loading recipe "${name}"…`,
		openingSaved: 'Opening the saved world…',
		backToWorld: (name: string) => `Back to world "${name}".`,
		loadedWorld: (name: string) => `Loaded world "${name}".`,
		loadedRecipe: (name: string) => `Loaded recipe "${name}".`,
		recipeDiffers: (name: string, stages: string) =>
			`Loaded recipe "${name}"; regenerated with differences in: ${stages}.`,
		upgradingPlanet: (name: string) => `Upgrading planet "${name}"…`,
		/** `lost`: how many edits name something the new planet does not have. */
		upgradedPlanet: (name: string, lost: number) => {
			const edits =
				lost === 0
					? 'All its edits still apply.'
					: `${n.plain(lost)} of its edits no longer ${n.plural(lost, 'finds what it names, and stays', 'find what they name, and stay')} in the log.`;
			return `Upgraded planet "${name}" to reach its poles, and regenerated it. ${edits}`;
		}
	},
	/** What went wrong, for the user; `cause` is technical and stays in English. */
	errors: {
		exportFailed: (why: string) => `Export failed: ${why}`,
		importFailed: (why: string) => `Import failed: ${why}`,
		openFailed: (why: string) => `Could not open the saved world: ${why}`,
		notWorld: 'Not a world file',
		damaged: (cause: string) => `The world file is damaged: ${cause}`,
		newer: (version: number) =>
			`This file was made by a newer version of the app (world format ${n.plain(version)})`,
		stageFailed: (stage: string, cause: string) => `${stage}: this stage failed. ${cause}`,
		other: (cause: string) => `Error: ${cause}`
	}
};

export type Catalogue = typeof en;
