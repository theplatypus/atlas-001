import type {
	ControlPointId,
	RegionId,
	SkeletonAnchorId,
	StepId,
	ValleyId
} from '$world/model/ids.js';
import { DEFAULT_VIEW, viewForStep } from '../views.js';
import { randomSeed } from '../randomSeed.js';
import type { WorldDetail } from '$world/detail/index.js';
import { DEFAULT_CONTOURS } from '$rendering/contours.js';
import type { MapViewSettings } from '../views.js';
import {
	GEOMETRY_DETAIL,
	matchingDetail,
	rememberDetail,
	startAtPreferredDetail
} from '../geometryDetail.js';
import { paramsOfTopic, topicById } from '../paramLayout.js';
import type { TopicId } from '../paramLayout.js';
import { sameParamValue, writeParamValue } from '../paramValues.js';
import { importError, runError } from '../errorText.js';
import { writeCounts } from '../stageCounts.js';
import { CrashWatch, thisPage } from '../crashWatch.js';
import type { Crash } from '../crashWatch.js';
import { allowedGrid, suggestGrid, thisDevice } from '../suggestedGrid.js';
import type { SuggestedGrid } from '../suggestedGrid.js';
import { drawn, isLong, progressAt } from '../generationProgress.js';
import type { GenerationProgress } from '../generationProgress.js';
import { language } from '$i18n/language.svelte.js';
import { paramTexts } from '$i18n/worldTexts.js';
import type { Catalogue } from '$i18n/en.js';
import type { ParamSpec } from '$world/pipeline/step.js';
import type { GeometryDetail } from '../geometryDetail.js';
import { describePlace } from '../describe.js';
import type { PlaceDetails } from '../describe.js';
import { nextManualControlPointId, nextManualHotspotId } from '$world/model/ids.js';
import type { ArtifactState, World, WorldExtent } from '$world/model/types.js';
import type { WorldEdit } from '$world/model/edits.js';
import { spansGlobe } from '$world/model/types.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_HOTSPOTS,
	ARTIFACT_PLATES,
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	ARTIFACT_RIVERS,
	ARTIFACT_SKELETON,
	FIELD_BIOME,
	FIELD_DELTA_LAND,
	FIELD_SEDIMENT,
	FIELD_TECTONICS,
	FIELD_HEIGHT,
	FIELD_GROWING_SEASON,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	FIELD_TEMPERATURE_SUMMER,
	FIELD_TEMPERATURE_WINTER,
	GRAPH_CONTROL_POINTS,
	GRAPH_HOTSPOTS,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	GRAPH_LAKES,
	GRAPH_RIVERS
} from '$world/model/types.js';
import {
	WORLD_PRESETS,
	createWorld,
	customExtent,
	footprintOf,
	parameterEdit,
	presetMatching
} from '$world/model/world.js';
import type { WorldFootprint } from '$world/model/world.js';
import { makeEdit, redoEdits, rerunEdited, undoEdits } from '$world/model/undo.js';
import type { ToRerun, UndoableEdit } from '$world/model/undo.js';
import { gridResolution } from '$world/generation/gridGeometry.js';
import { ridgeFacts, valleyFacts } from '$world/skeleton/inspect.js';
import { installBrowserRowPool } from '$world/parallel/browserPool.js';
import { isHandheld } from '$world/parallel/device.js';
import { startStageWorkers, stopStageWorkers } from '$world/pipeline/stageWorkers.js';
import { STEPS, getStep } from '$world/pipeline/registry.js';
import {
	artifactState,
	runStale,
	runStep,
	runStepAndDownstream
} from '$world/pipeline/pipeline.js';
import type { BeforeStep, StepRunResult } from '$world/pipeline/pipeline.js';
import { compareWithRecorded, worldSerializer } from '$world/serialization/serializer.js';
import type { LoadedWorld, SaveKind } from '$world/serialization/serializer.js';
import type { WorldEditDraft } from '$world/model/edits.js';
import { encodeWorld } from '../storage/encodeWorld.js';
import { SavedWorlds } from '../storage/savedWorlds.js';
import { MapExports } from './mapExports.svelte.js';
import { WorldKeeper } from '../storage/worldKeeper.svelte.js';
import type { Opened } from '../storage/worldKeeper.svelte.js';

export type Selection =
	| { kind: 'region'; id: RegionId }
	| { kind: 'controlPoint'; id: ControlPointId }
	| { kind: 'riverEdge'; id: string }
	| { kind: 'riverNode'; id: string }
	| { kind: 'plate'; id: string }
	| { kind: 'hotspot'; id: string }
	| { kind: 'valley'; id: string }
	| { kind: 'ridge'; id: string }
	| null;

/** Which graph the inspector is currently reading. */
export type GraphMode = MapViewSettings['graphMode'];

/** Something to say, in whichever language is chosen when it is read. */
export type Say = (text: Catalogue) => string;

/** Everything one action changed in the world: undone, and redone, together. */
interface Step {
	/** What the status line said of it. */
	say: Say;
	edits: UndoableEdit[];
}

/** Something to do to the world once the run under way has ended. */
interface Waiting {
	apply: (world: World, rerun: ToRerun) => void;
	/** What to say while the world regenerates, and once it has. */
	doing: Say;
	done: Say;
}

/** What a step did, to name it in a sentence or on a button. */
const nameOf = (step: Step, text: Catalogue): string => step.say(text).replace(/\.$/, '');

export const DEFAULT_SEED = 'atlas-01';

/**
 * Editor state.
 *
 * The canonical world is a plain object held privately: it is never wrapped in
 * `$state`, so Graphology instances and TypedArrays are not proxied and no
 * generation code can accidentally depend on Svelte reactivity. UI reactivity
 * is driven by a `version` counter bumped whenever the world changes.
 */
class EditorStore {
	#world: World = startAtPreferredDetail(createWorld({ seed: DEFAULT_SEED }));
	/** Saves the world in the browser as it is worked on, and keeps the ones before it. */
	readonly keeper = new WorldKeeper(encodeWorld, (problem) =>
		this.bump((t) => t.savedWorlds.problems[problem])
	);
	/** Saves the map as an image, and the terrain as a heightmap. */
	readonly exports = new MapExports(
		() => this.#world.metadata,
		// Not `bump`, which has the map draw the whole world again: it is as it was.
		(say) => (this.#say = say)
	);
	/** Counts the worlds asked for, so that one slow to open does not replace a later one. */
	#asked = 0;
	/** A saved world is being read. */
	opening = $state(false);

	constructor() {
		this.keeper.replace(this.#world);
	}

	version = $state(0);
	selection = $state<Selection>(null);
	busy = $state(false);
	/** How far the run under way is; none between runs. */
	progress = $state.raw<GenerationProgress | null>(null);
	/**
	 * Whether the map has a world to draw: not before the first one, nor while
	 * a new one is first being made. An edit's regeneration leaves it true.
	 */
	hasWorld = $state(false);
	/** What the status line says, kept unsaid so that it follows the language. */
	#say = $state.raw<Say>((t) => t.status.empty);
	// What the map shows. Initialised from DEFAULT_VIEW, which is where a new
	// world returns them; see views.ts for what each means.
	/** How region polygons are coloured. */
	baseLayer = $state<MapViewSettings['baseLayer']>(DEFAULT_VIEW.baseLayer);
	/** Which field is drawn underneath the regions, if any. */
	fieldLayer = $state<MapViewSettings['fieldLayer']>(DEFAULT_VIEW.fieldLayer);
	hillshade = $state(DEFAULT_VIEW.hillshade);
	/**
	 * Which handles the map offers to drag: region control points, river
	 * nodes or plate motion arrows. One kind at a time, so handles never sit
	 * on top of each other and a click always means one thing.
	 */
	handles = $state<MapViewSettings['handles']>(DEFAULT_VIEW.handles);
	/** Lakes, saline lakes and salt flats. */
	showLakes = $state(DEFAULT_VIEW.showLakes);
	/** Region fills and borders; hidden, the map shows only the land beneath. */
	showRegions = $state(DEFAULT_VIEW.showRegions);
	showAdjacency = $state(DEFAULT_VIEW.showAdjacency);
	showRivers = $state(DEFAULT_VIEW.showRivers);
	/** The traced shoreline: crisp at any zoom, where the raster is blocks. */
	showCoastline = $state(DEFAULT_VIEW.showCoastline);
	/** Contour lines, over every map. */
	showContours = $state(DEFAULT_VIEW.showContours);
	/**
	 * Height between contour lines, in metres. A way of looking at the
	 * terrain, like the layers, so no view or stage changes it.
	 */
	contourInterval = $state(DEFAULT_CONTOURS.interval);
	/**
	 * How contour lines are drawn: plain, or illuminated (Tanaka) - light where
	 * their slope faces the light, dark where it turns away. Like the interval,
	 * no view or stage changes it.
	 */
	contourStyle = $state<'plain' | 'illuminated'>('plain');
	/** Index contours labelled with their height. Like the style, no view or stage changes it. */
	contourLabels = $state(true);
	/** Sea ice, over whichever map is showing. */
	showSeaIce = $state(DEFAULT_VIEW.showSeaIce);
	/** Plate boundaries, coloured by what they do. */
	showPlates = $state(DEFAULT_VIEW.showPlates);
	/** Hotspots, their tracks and the sutures of the older plates. */
	showIntraplate = $state(DEFAULT_VIEW.showIntraplate);
	graphMode = $state<GraphMode>(DEFAULT_VIEW.graphMode);
	/**
	 * Render on a sphere rather than a flat map. A display choice, except that
	 * going between a planet and a bounded world picks the shape that suits it
	 * (see `#replaceWorld`).
	 */
	globeView = $state(false);
	/**
	 * Raise the map into 3D terrain by its detailed elevation, tiltable and
	 * rotatable. Like the globe, a display choice: no view or stage changes it.
	 */
	terrain3d = $state(false);
	/** Id of the size preset the next world will be built at. */
	/** Id of the size the next world will be built at: a preset's, or 'custom'. */
	worldPreset = $state<string>('region');
	/** The footprint a Custom size stands for, as typed; limits apply when it is used. */
	customSize = $state<WorldFootprint>(footprintOf(WORLD_PRESETS[0]!.extent));
	/** The grid of the next world: the one suggested for its size, that of the world on the map, or one typed. */
	gridSize = $state(gridResolution(this.#world));
	/** The grid the world on the map was last seen on. */
	#gridSeen = gridResolution(this.#world);
	/** What closed the page on the last visit, if the browser did. */
	crash = $state.raw<Crash | null>(null);
	/** A finer grid than is suggested where memory is short has crashed this browser. */
	#gridCrashed = $state(false);
	#watch: CrashWatch | null = null;
	/** Whether a large world is yet to be drawn for the first time since it was made or opened. */
	undrawn = $state(false);
	/** Whether it was made here, and not only opened. */
	#madeHere = false;
	/** Regenerate stale stages automatically after an edit (on drag end, not during). */
	liveUpdate = $state(true);
	/**
	 * The parameter topic open in the panel, if any. Kept when a new world is
	 * generated, so a world can be retuned topic by topic.
	 */
	openTopic = $state<TopicId | null>(null);
	/** The stage whose details the pipeline strip shows, if any. */
	selectedStage = $state<StepId | null>(null);
	/** What the parameter search holds; it filters from two characters on. */
	paramQuery = $state('');
	/**
	 * The parameter wiki, when open: the topic page shown and the parameter
	 * section, as `stage.key`, to bring into view (null for the page's top).
	 */
	wiki = $state<{ topic: TopicId; section: string | null } | null>(null);
	/** A regeneration was asked for while one was running: run once more after it. */
	#rerun = false;
	/** The steps taken in this session, latest last, and those undone since the last of them. */
	#done = $state.raw<readonly Step[]>([]);
	#undone = $state.raw<readonly Step[]>([]);
	/** Undos and redos asked for during a run, and edits made after them, in order. */
	#waiting: Waiting[] = [];
	/** A planet just opened that was saved before planets reached their poles, until it has been regenerated. */
	#upgraded: World | null = null;
	/** A recipe just opened, until it has been regenerated and checked. */
	#recipe: {
		world: World;
		lastEdit: WorldEdit | undefined;
		recordedHashes: Record<string, string>;
	} | null = null;

	get world(): World {
		return this.#world;
	}

	/**
	 * Reads the version counter so the calling getter re-runs when the world
	 * changes. The world itself is not reactive on purpose.
	 */
	#track(): number {
		return this.version;
	}

	get seed(): string {
		this.#track();
		return this.#world.metadata.seed;
	}

	/** The status line. */
	get message(): string {
		return this.#say(language.text);
	}

	bump(say?: Say): void {
		this.version += 1;
		this.#followGrid();
		if (say) this.#say = say;
	}

	stateOf(artifactId: string): ArtifactState {
		this.#track();
		return artifactState(this.#world, artifactId);
	}

	/**
	 * Whether the biome stage gave each region one biome. The map then draws
	 * biomes as the region polygons themselves, whose borders are exact,
	 * rather than tracing the field.
	 */
	get biomesFollowRegions(): boolean {
		return this.paramsOf('biomes').shapes === 'regions';
	}

	paramsOf(stepId: StepId): Record<string, unknown> {
		this.#track();
		return { ...getStep(stepId).defaultParams, ...(this.#world.pipeline.stepParams[stepId] ?? {}) };
	}

	/** The specification of one stage parameter. */
	specOf(stepId: StepId, key: string): ParamSpec | undefined {
		return getStep(stepId).paramSpecs.find((spec) => spec.key === key);
	}

	/** A parameter's default, as its stage declares it. */
	defaultOf(stepId: StepId, key: string): unknown {
		return getStep(stepId).defaultParams[key];
	}

	/** Whether a parameter differs from its stage's default. */
	isChanged(stepId: StepId, key: string): boolean {
		const value = this.paramsOf(stepId)[key];
		return !sameParamValue(this.specOf(stepId, key), value, getStep(stepId).defaultParams[key]);
	}

	/** How many of a topic's parameters differ from their defaults. */
	changedCount(topicId: TopicId): number {
		return paramsOfTopic(topicById(topicId)).filter((p) => this.isChanged(p.step, p.key)).length;
	}

	provenanceOf(stepId: StepId) {
		this.#track();
		return this.#world.pipeline.provenance[stepId];
	}

	// --- world lifecycle -------------------------------------------------

	/**
	 * Replaces the current world, which is kept, with a fresh one.
	 *
	 * This always rebuilds, even when the seed text is unchanged, so the button
	 * doubles as a reset. It runs the pipeline straight away: asking for a new
	 * world and getting a blank map is not a useful outcome.
	 */
	async newWorld(seed: string, extent?: WorldExtent): Promise<void> {
		this.#ask();
		const world = startAtPreferredDetail(
			createWorld({ seed, extent: extent ?? this.presetExtent })
		);
		const resolution = extent ? this.#suggestFor(extent).cells : this.gridSize;
		world.pipeline.stepParams.height = { ...world.pipeline.stepParams.height, resolution };
		this.#replaceWorld(world);
		this.selection = null;
		this.bump((t) => t.status.newWorld(seed));
		await this.runAll();
	}

	/**
	 * Puts another world on the map. A planet opens on the globe and a bounded
	 * world on the flat map; between two worlds of the same kind, the shape
	 * chosen by hand is kept.
	 */
	#replaceWorld(world: World, from?: { opened?: Opened; imported?: boolean }): void {
		this.keeper.replace(world, from);
		this.#show(world);
	}

	#show(world: World): void {
		const planet = spansGlobe(world.metadata.extent);
		if (planet !== spansGlobe(this.#world.metadata.extent)) this.globeView = planet;
		this.#world = world;
		this.#done = [];
		this.#undone = [];
		this.#waiting = [];
		// A new world, or a recipe, has nothing to draw until its stages have run.
		this.hasWorld = artifactState(world, ARTIFACT_CONTROL_POINTS) !== 'missing';
	}

	/** Another world is asked for. Returns whether yet another has been since. */
	#ask(): () => boolean {
		this.opening = false;
		const asked = ++this.#asked;
		return () => asked !== this.#asked;
	}

	/**
	 * Whether the world on the map may be replaced. Only asks when the browser
	 * cannot save it, since it is kept otherwise.
	 */
	#mayReplace(openedKey?: string): boolean {
		if (!this.keeper.mustAsk(openedKey)) return true;
		const agreed = window.confirm(language.text.savedWorlds.confirmLoss);
		if (agreed) this.keeper.giveUp();
		return agreed;
	}

	/** A new world opens on the default view, whatever was being looked at. */
	setSeed(seed: string): void {
		if (!this.#mayReplace()) return;
		this.#viewBeforeStep = null;
		this.applyView(DEFAULT_VIEW);
		void this.newWorld(seed);
	}

	/** The view as it stands. */
	currentView(): MapViewSettings {
		return {
			fieldLayer: this.fieldLayer,
			baseLayer: this.baseLayer,
			hillshade: this.hillshade,
			showRegions: this.showRegions,
			showRivers: this.showRivers,
			showLakes: this.showLakes,
			showCoastline: this.showCoastline,
			showContours: this.showContours,
			showPlates: this.showPlates,
			showIntraplate: this.showIntraplate,
			showSeaIce: this.showSeaIce,
			showAdjacency: this.showAdjacency,
			handles: this.handles,
			graphMode: this.graphMode
		};
	}

	/** A new world from a seed picked at random; returns that seed. */
	generateRandomWorld(): string {
		const seed = randomSeed();
		this.setSeed(seed);
		return seed;
	}

	/** Shows the map as `view` says. */
	applyView(view: MapViewSettings): void {
		this.fieldLayer = view.fieldLayer;
		this.baseLayer = view.baseLayer;
		this.hillshade = view.hillshade;
		this.showRegions = view.showRegions;
		this.showRivers = view.showRivers;
		this.showLakes = view.showLakes;
		this.showCoastline = view.showCoastline;
		this.showContours = view.showContours;
		this.showPlates = view.showPlates;
		this.showIntraplate = view.showIntraplate;
		this.showSeaIce = view.showSeaIce;
		this.showAdjacency = view.showAdjacency;
		this.handles = view.handles;
		this.graphMode = view.graphMode;
	}

	/**
	 * The view from before a stage was opened, to go back to when it is
	 * closed. Kept while moving from one stage to the next, so closing the
	 * last returns to where the user was before any of them.
	 */
	#viewBeforeStep: MapViewSettings | null = null;

	/** Shows what a pipeline stage is about: its output, and the handles that edit it. */
	focusStep(stepId: StepId): void {
		this.#viewBeforeStep ??= this.currentView();
		this.applyView(viewForStep(stepId));
	}

	/** Back to the view from before the stages were opened. */
	leaveStep(): void {
		if (!this.#viewBeforeStep) return;
		this.applyView(this.#viewBeforeStep);
		this.#viewBeforeStep = null;
	}

	/**
	 * Opens a parameter topic, or closes the open one with `null`. Opening shows
	 * the view of the topic's stage, as opening a stage does; closing goes back
	 * to the selected stage's view if one is still selected, else to the view
	 * from before.
	 */
	showTopic(id: TopicId | null): void {
		this.openTopic = id;
		if (id) this.focusStep(topicById(id).focusStep);
		else this.#refocus();
	}

	/**
	 * Opens the parameter wiki on a topic's page, at a parameter's section when
	 * one is given. The panel, the map view and the search stay as they are.
	 */
	openWiki(topic: TopicId, section: string | null = null): void {
		this.wiki = { topic, section };
	}

	/** Closes the parameter wiki. */
	closeWiki(): void {
		this.wiki = null;
	}

	/** Selects a stage in the pipeline strip, or deselects with `null`; views as for topics. */
	selectStage(stepId: StepId | null): void {
		this.selectedStage = stepId;
		if (stepId) this.focusStep(stepId);
		else this.#refocus();
	}

	/** After something closed: the view of whatever is still open, or the view from before. */
	#refocus(): void {
		if (this.selectedStage) this.focusStep(this.selectedStage);
		else if (this.openTopic) this.focusStep(topicById(this.openTopic).focusStep);
		else this.leaveStep();
	}

	/** The extent the next world will be built at: the preset's, or the custom footprint's. */
	get presetExtent(): WorldExtent {
		if (this.worldPreset === 'custom') return customExtent(this.customSize);
		const preset = WORLD_PRESETS.find((p) => p.id === this.worldPreset);
		return preset?.extent ?? WORLD_PRESETS[0]!.extent;
	}

	/**
	 * Picks the size of the next world. Switching to Custom starts from the
	 * size selected before - made valid, so a planet starts Custom as the
	 * widest region rather than as a width no custom world can have.
	 */
	selectSize(id: string): void {
		if (id === 'custom' && this.worldPreset !== 'custom') {
			this.customSize = footprintOf(customExtent(footprintOf(this.presetExtent)));
		}
		this.worldPreset = id;
		this.gridSize = this.suggestedGrid.cells;
	}

	/** Another custom footprint for the next world. */
	setCustomSize(size: WorldFootprint): void {
		this.customSize = size;
		this.gridSize = this.suggestedGrid.cells;
	}

	/** The grid to start the next world from: lower than usual where that is likely too much. */
	get suggestedGrid(): SuggestedGrid {
		return this.#suggestFor(this.presetExtent);
	}

	#suggestFor(extent: WorldExtent): SuggestedGrid {
		return suggestGrid(extent, thisDevice(), this.#gridCrashed);
	}

	/** Picks the grid of the next world, or the nearest that can be used. */
	setGridSize(cells: number): void {
		this.gridSize = allowedGrid(cells);
	}

	/** The next world's grid follows that of the world on the map, whenever that changes. */
	#followGrid(): void {
		const cells = gridResolution(this.#world);
		if (cells === this.#gridSeen) return;
		this.#gridSeen = cells;
		this.gridSize = cells;
	}

	get extent(): WorldExtent {
		this.#track();
		return this.#world.metadata.extent;
	}

	/** True when the current world wraps in longitude. */
	get isPlanet(): boolean {
		this.#track();
		return spansGlobe(this.#world.metadata.extent);
	}

	// --- pipeline --------------------------------------------------------

	async run(stepId: StepId): Promise<void> {
		await this.#guard(async (world) => {
			const result = await runStep(world, stepId);
			this.bump((t) =>
				t.status.stageRan(
					t.world.stages[stepId]!.label,
					writeCounts(t, result.counts),
					result.durationMs,
					result.replayedEdits
				)
			);
		});
	}

	async runDownstream(stepId: StepId): Promise<void> {
		await this.#guard(async (world) => {
			const results = await runStepAndDownstream(world, stepId, STEPS, this.#beforeStep);
			const total = results.reduce((sum, r) => sum + r.durationMs, 0);
			this.bump((t) => t.status.regenerated(results.length, total));
		});
	}

	/**
	 * Runs every stale stage. Asked while a run is going, it runs once more
	 * after that run instead of being dropped, however often it was asked.
	 */
	async runAll(): Promise<void> {
		if (this.busy) {
			this.#rerun = true;
			return;
		}
		await this.#guard(async (world) => {
			const results = await runStale(world, STEPS, this.#beforeStep);
			const changed = results.length > 0;
			// Replaced during the run: what the line says is about another world.
			if (world !== this.#world) return changed;
			const report = this.#upgradeReport(world, results) ?? this.#recipeReport(world);
			if (report) {
				this.bump(report);
			} else if (!changed) {
				this.bump((t) => t.status.upToDate);
			} else {
				const total = results.reduce((sum, r) => sum + r.durationMs, 0);
				this.bump((t) => t.status.computed(results.length, total));
			}
			return changed;
		});
	}

	setParam(stepId: StepId, key: string, value: unknown): void {
		this.#edit(
			(t) =>
				t.status.paramSet(
					t.world.stages[stepId]!.label,
					paramTexts(t, stepId, key).label,
					writeParamValue(t, `${stepId}.${key}`, this.specOf(stepId, key), value)
				),
			parameterEdit(stepId, key, value)
		);
		if (this.liveUpdate) void this.runAll();
	}

	/** The geometry detail preset the current parameters match, or 'custom'. */
	get geometryDetail(): GeometryDetail | 'custom' {
		return matchingDetail((step) => this.paramsOf(step));
	}

	/** How far contour lines are simplified, in grid cells: by the detail preset. */
	get contourSimplify(): number {
		const detail = this.geometryDetail;
		return detail === 'custom'
			? DEFAULT_CONTOURS.simplify
			: GEOMETRY_DETAIL[detail].contourSimplify;
	}

	/** Sets every stage parameter a detail preset covers, then regenerates once. */
	setGeometryDetail(level: GeometryDetail): void {
		this.#edit(
			(t) => t.status.detailSet(t.detail[level]),
			...GEOMETRY_DETAIL[level].settings.map(([step, key, value]) =>
				parameterEdit(step, key, value)
			)
		);
		// Choosing it on the welcome card must not make a world.
		if (this.liveUpdate && this.hasWorld) void this.runAll();
	}

	/** Sets the detail, and keeps it for the worlds generated from now on in this browser. */
	preferDetail(level: GeometryDetail): void {
		rememberDetail(level);
		this.setGeometryDetail(level);
	}

	/** Puts one parameter back to its stage's default. */
	resetParam(stepId: StepId, key: string): void {
		this.setParam(stepId, key, getStep(stepId).defaultParams[key]);
	}

	/** Puts every changed parameter of a topic back to its default, then regenerates once. */
	resetTopic(topicId: TopicId): void {
		const topic = topicById(topicId);
		const changed = paramsOfTopic(topic).filter((p) => this.isChanged(p.step, p.key));
		if (changed.length === 0) return;
		this.#edit(
			(t) => t.status.topicReset(t.topics[topicId], changed.length),
			...changed.map(({ step, key }) => parameterEdit(step, key, getStep(step).defaultParams[key]))
		);
		if (this.liveUpdate) void this.runAll();
	}

	/** Shows how far a run is, before a stage that may hold the page up. */
	#beforeStep: BeforeStep = async (stepId, planned) => {
		this.progress = progressAt(stepId, planned);
		if (isLong(stepId)) await drawn();
	};

	/** Notes that the world on the map is being made, or opened, in case that crashes the page. */
	#watchWorld(made: boolean): void {
		this.#madeHere = made;
		this.undrawn = this.#watch?.begin(gridResolution(this.#world)) ?? false;
	}

	#endWatch(worked: boolean): void {
		if (!this.undrawn) return;
		this.undrawn = false;
		this.#watch?.end(worked);
		if (this.#watch) this.#gridCrashed = this.#watch.tooFine;
	}

	/** The map has drawn the world on it, which is when a page holds the most. */
	worldDrawn(): void {
		if (!this.busy) this.#endWatch(this.#madeHere);
	}

	/** Runs stages on the world on the map. `fn` returns false if it changed nothing. */
	async #guard(fn: (world: World) => Promise<boolean | void>): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		const world = this.#world;
		let changed = true;
		this.keeper.runStarted(world);
		this.#watchWorld(true);
		let failed = false;
		try {
			changed = (await fn(world)) !== false;
		} catch (error) {
			failed = true;
			this.bump((t) => runError(t, error));
		} finally {
			this.busy = false;
			this.progress = null;
			if (failed) this.#endWatch(false);
			// Before the map draws the world, which is when the page holds the most.
			const more = this.#waiting.length > 0 || this.#rerun;
			if (isHandheld() && !more) stopStageWorkers();
			this.keeper.runEnded(world, changed);
			this.version += 1;
			// Still to come when the world was replaced during the run.
			if (!this.#rerun) {
				this.hasWorld = artifactState(this.#world, ARTIFACT_CONTROL_POINTS) !== 'missing';
			}
		}
		if (this.#waiting.length > 0) {
			await this.#guard((world) => this.#catchUp(world));
		} else if (this.#rerun) {
			this.#rerun = false;
			await this.runAll();
		}
	}

	// --- editing ---------------------------------------------------------

	/**
	 * Makes the edits of one action on the world on the map, which is then to
	 * be saved, and says what it did. They are one step to undo.
	 */
	#edit(say: Say, ...drafts: WorldEditDraft[]): void {
		const step: Step = { say, edits: [] };
		const apply = (world: World): void => {
			step.edits = drafts.map((draft) => makeEdit(world, draft));
		};
		// What is chosen before there is a world is how it will be made.
		if (this.hasWorld || this.busy) {
			this.#done = [...this.#done, step];
			this.#undone = [];
		}
		if (this.#waiting.length > 0) {
			// After the undos asked for before it.
			this.#waiting.push({ apply, doing: say, done: say });
		} else {
			apply(this.#world);
			this.keeper.edited();
		}
		this.bump(say);
	}

	/** What undoing would take back, or null if there is nothing to undo. */
	get undoable(): string | null {
		const step = this.#done.at(-1);
		return step ? nameOf(step, language.text) : null;
	}

	/** What redoing would put back, or null if there is nothing to redo. */
	get redoable(): string | null {
		const step = this.#undone.at(-1);
		return step ? nameOf(step, language.text) : null;
	}

	/** Takes back the last step, once the run under way has ended. */
	async undo(): Promise<void> {
		const step = this.#done.at(-1);
		if (!step) return;
		this.#done = this.#done.slice(0, -1);
		this.#undone = [...this.#undone, step];
		await this.#goThrough({
			apply: (world, rerun) => undoEdits(world, step.edits, rerun),
			doing: (t) => t.status.undoing(nameOf(step, t)),
			done: (t) => t.status.undone(nameOf(step, t))
		});
	}

	/** Puts back the last step undone, once the run under way has ended. */
	async redo(): Promise<void> {
		const step = this.#undone.at(-1);
		if (!step) return;
		this.#undone = this.#undone.slice(0, -1);
		this.#done = [...this.#done, step];
		await this.#goThrough({
			apply: (world) => redoEdits(world, step.edits),
			doing: (t) => t.status.redoing(nameOf(step, t)),
			done: (t) => t.status.redone(nameOf(step, t))
		});
	}

	async #goThrough(asked: Waiting): Promise<void> {
		this.#waiting.push(asked);
		this.#say = asked.doing;
		if (!this.busy) await this.#guard((world) => this.#catchUp(world));
	}

	/**
	 * Does what was waiting, in order, then brings what was edited up to date,
	 * and everything after it as well if edits regenerate it. The map is drawn
	 * again once, at the end: drawing a planet holds the stages up for seconds.
	 */
	async #catchUp(world: World): Promise<void> {
		const asked = this.#waiting.splice(0);
		const rerun: ToRerun = new Map();
		for (const { apply } of asked) {
			apply(world, rerun);
			this.keeper.edited();
		}
		const sayAll =
			(which: 'doing' | 'done'): Say =>
			(t) =>
				asked.map((one) => one[which](t)).join(' ');
		this.#say = sayAll('doing');
		await rerunEdited(world, rerun);

		let all = this.liveUpdate;
		// Replaced during the run, it leaves the run asked for to the new one.
		if (world === this.#world) {
			this.#letGoOfMissing();
			all ||= this.#rerun;
			this.#rerun = false;
		}
		if (all) await runStale(world, STEPS, this.#beforeStep);
		if (world !== this.#world) return;
		this.#letGoOfMissing();
		this.bump(sayAll('done'));
	}

	/**
	 * Moves a river node and bends the reaches that meet it. Nothing is
	 * derived from the rivers, so nothing needs regenerating: the edit is
	 * applied in place, and replayed whenever the rivers are rebuilt.
	 */
	moveRiverNode(nodeId: string, x: number, y: number): void {
		this.selection = { kind: 'riverNode', id: nodeId };
		this.#edit((t) => t.status.riverNodeMoved(nodeId), {
			kind: 'moveRiverNode',
			target: ARTIFACT_RIVERS,
			nodeId,
			x,
			y
		});
	}

	/**
	 * Sets a plate's speed and heading. The plates stay valid - the edit is
	 * applied to them in place - but the boundaries, uplift and everything
	 * built on them are recomputed.
	 */
	setPlateMotion(plateId: string, speed: number, heading: number): void {
		const plates = this.#world.graphs.get(GRAPH_PLATES);
		if (!plates?.hasNode(plateId)) return;
		this.selection = { kind: 'plate', id: plateId };
		this.#edit((t) => t.status.plateMotion(plateId, speed, heading), {
			kind: 'setPlateMotion',
			target: ARTIFACT_PLATES,
			plateId,
			speed,
			heading
		});
		if (this.liveUpdate) void this.runAll();
	}

	/**
	 * Moves a hotspot. The hotspots stay valid - the edit is applied to them in
	 * place - but its track, its volcanoes and everything built on them are
	 * recomputed; the plates are not.
	 */
	moveHotspot(hotspotId: string, x: number, y: number): void {
		this.selection = { kind: 'hotspot', id: hotspotId };
		this.#edit((t) => t.status.moved(hotspotId), {
			kind: 'moveHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId,
			x,
			y
		});
		if (this.liveUpdate) void this.runAll();
	}

	/**
	 * Moves an anchor of the relief skeleton. The skeleton stays valid - the
	 * edit is applied to it in place - but the terrain, the rivers and
	 * everything built on them are recomputed.
	 */
	moveSkeletonAnchor(anchorId: SkeletonAnchorId, x: number, y: number): void {
		this.#edit((t) => t.status.moved(anchorId), {
			kind: 'moveSkeletonAnchor',
			target: ARTIFACT_SKELETON,
			anchorId,
			x,
			y
		});
		if (this.liveUpdate) void this.runAll();
	}

	/**
	 * Removes a valley of the relief skeleton, with every valley joining it
	 * upstream: the high ground stands where they ran once the terrain is
	 * recomputed.
	 */
	removeValley(valleyId: ValleyId): void {
		if (this.selection?.kind === 'valley' && this.selection.id === valleyId) {
			this.selection = null;
		}
		this.#edit((t) => t.status.valleyRemoved(valleyId), {
			kind: 'removeValley',
			target: ARTIFACT_SKELETON,
			valleyId
		});
		if (this.liveUpdate) void this.runAll();
	}

	/** Adds a hotspot by hand, with an `hs_m####` id, and selects it. */
	addHotspot(x: number, y: number): string {
		const hotspotId = nextManualHotspotId(this.#world.metadata.counters);
		this.selection = { kind: 'hotspot', id: hotspotId };
		this.#edit((t) => t.status.added(hotspotId), {
			kind: 'addHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId,
			x,
			y
		});
		if (this.liveUpdate) void this.runAll();
		return hotspotId;
	}

	removeHotspot(hotspotId: string): void {
		if (this.selection?.kind === 'hotspot' && this.selection.id === hotspotId) {
			this.selection = null;
		}
		this.#edit((t) => t.status.removed(hotspotId), {
			kind: 'removeHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId
		});
		if (this.liveUpdate) void this.runAll();
	}

	/** Everything the world knows about one place, for the details popup. */
	describeAt(
		lon: number,
		lat: number,
		shown?: { detail: WorldDetail; level: number }
	): PlaceDetails {
		this.#track();
		return describePlace(this.#world, lon, lat, shown);
	}

	moveControlPoint(pointId: ControlPointId, x: number, y: number): void {
		this.#edit((t) => t.status.moved(pointId), {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId,
			x,
			y
		});
		if (this.liveUpdate) void this.runAll();
	}

	addControlPoint(x: number, y: number): ControlPointId {
		const pointId = nextManualControlPointId(this.#world.metadata.counters);
		this.selection = { kind: 'controlPoint', id: pointId };
		this.#edit((t) => t.status.added(pointId), {
			kind: 'addControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId,
			x,
			y
		});
		if (this.liveUpdate) void this.runAll();
		return pointId;
	}

	removeControlPoint(pointId: ControlPointId): void {
		if (this.selection?.kind === 'controlPoint' && this.selection.id === pointId) {
			this.selection = null;
		}
		this.#edit((t) => t.status.removed(pointId), {
			kind: 'removeControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId
		});
		if (this.liveUpdate) void this.runAll();
	}

	toggleControlPointLock(pointId: ControlPointId): void {
		const graph = this.#world.graphs.get(GRAPH_CONTROL_POINTS);
		const locked = graph?.getNodeAttribute(pointId, 'locked') === true;
		this.#edit((t) => (locked ? t.status.unlocked(pointId) : t.status.locked(pointId)), {
			kind: 'setControlPointLock',
			target: ARTIFACT_CONTROL_POINTS,
			pointId,
			locked: !locked
		});
	}

	// --- selection -------------------------------------------------------

	selectRegion(id: RegionId): void {
		this.selection = { kind: 'region', id };
		this.graphMode = 'regions';
		this.version += 1;
	}

	/** Selecting a river switches the inspector to the river DAG. */
	selectRiverEdge(id: string): void {
		this.selection = { kind: 'riverEdge', id };
		this.graphMode = 'rivers';
		this.version += 1;
	}

	selectRiverNode(id: string): void {
		this.selection = { kind: 'riverNode', id };
		this.graphMode = 'rivers';
		this.version += 1;
	}

	selectPlate(id: string): void {
		this.selection = { kind: 'plate', id };
		this.graphMode = 'regions';
		this.version += 1;
	}

	/** The selected plate, or the plate under the selected region. */
	get selectedPlateId(): string | null {
		this.#track();
		const selection = this.selection;
		if (!selection) return null;
		if (selection.kind === 'plate') return selection.id;
		const regionId = this.selectedRegionId;
		const regions = this.#world.graphs.get(GRAPH_REGIONS);
		if (!regionId || !regions?.hasNode(regionId)) return null;
		return (regions.getNodeAttribute(regionId, 'plate') as string | undefined) ?? null;
	}

	selectHotspot(id: string): void {
		this.selection = { kind: 'hotspot', id };
		this.graphMode = 'regions';
		this.version += 1;
	}

	selectValley(id: string): void {
		this.selection = { kind: 'valley', id };
		this.graphMode = 'regions';
		this.version += 1;
	}

	selectRidge(id: string): void {
		this.selection = { kind: 'ridge', id };
		this.graphMode = 'regions';
		this.version += 1;
	}

	selectControlPoint(id: ControlPointId): void {
		this.selection = { kind: 'controlPoint', id };
		this.graphMode = 'regions';
		this.version += 1;
	}

	/** Whether this exact thing is what is selected, so clicking it again can let it go. */
	isSelected(kind: NonNullable<Selection>['kind'], id: string): boolean {
		return this.selection?.kind === kind && this.selection.id === id;
	}

	clearSelection(): void {
		this.selection = null;
		this.version += 1;
	}

	/** Lets go of the selection if what is selected is no longer in the world. */
	#letGoOfMissing(): void {
		const selection = this.selection;
		if (!selection) return;
		const { id } = selection;
		const { graphs } = this.#world;
		const there = {
			region: () => graphs.get(GRAPH_REGIONS)?.hasNode(id),
			controlPoint: () => graphs.get(GRAPH_CONTROL_POINTS)?.hasNode(id),
			riverEdge: () => graphs.get(GRAPH_RIVERS)?.hasEdge(id),
			riverNode: () => graphs.get(GRAPH_RIVERS)?.hasNode(id),
			plate: () => graphs.get(GRAPH_PLATES)?.hasNode(id),
			hotspot: () => graphs.get(GRAPH_HOTSPOTS)?.hasNode(id),
			valley: () => valleyFacts(this.#world, id) !== undefined,
			ridge: () => ridgeFacts(this.#world, id) !== undefined
		}[selection.kind]();
		if (!there) this.selection = null;
	}

	/** Region that corresponds to the current selection, in either direction. */
	get selectedRegionId(): RegionId | null {
		this.#track();
		const selection = this.selection;
		if (!selection) return null;
		if (selection.kind === 'region') return selection.id;
		const regions = this.#world.graphs.get(GRAPH_REGIONS);
		if (!regions) return null;
		let found: RegionId | null = null;
		regions.forEachNode((nodeId, attributes) => {
			if (found) return;
			if (attributes.sourceControlPointId === selection.id) found = nodeId as RegionId;
		});
		return found;
	}

	get selectedControlPointId(): ControlPointId | null {
		this.#track();
		const selection = this.selection;
		if (!selection) return null;
		if (selection.kind === 'controlPoint') return selection.id;
		const regions = this.#world.graphs.get(GRAPH_REGIONS);
		if (!regions?.hasNode(selection.id)) return null;
		return regions.getNodeAttribute(selection.id, 'sourceControlPointId') as ControlPointId;
	}

	// --- serialization ---------------------------------------------------

	/** The world as a file. Ask between runs: a stage under way is half made. */
	exportWorld(): Promise<Uint8Array<ArrayBuffer>> {
		return this.#export('full');
	}

	/** Only what regenerates the world: its seed, parameters and edits. */
	exportRecipe(): Promise<Uint8Array<ArrayBuffer>> {
		return this.#export('recipe');
	}

	async #export(kind: SaveKind): Promise<Uint8Array<ArrayBuffer>> {
		const world = this.#world;
		const edits = world.edits.length;
		const file = await worldSerializer.encode(world, { kind });
		this.keeper.exported(world, edits);
		return file;
	}

	/**
	 * Opens a world file, of either format version. A recipe is regenerated.
	 * If the file cannot be read, this throws and the current world stays.
	 */
	async importWorld(bytes: Uint8Array): Promise<void> {
		const superseded = this.#ask();
		const loaded = await worldSerializer.decode(bytes);
		if (superseded() || !this.#mayReplace()) return;
		this.#replaceWorld(loaded.world, { imported: true });
		await this.#afterLoading(loaded);
	}

	/**
	 * Saves worlds in this browser from now on, and reads the ones it has.
	 * Until this is called nothing is saved.
	 */
	async keepWorlds(): Promise<void> {
		const page = thisPage();
		if (page && !this.#watch) {
			this.#watch = new CrashWatch(page);
			const suggested = this.gridSize === this.suggestedGrid.cells;
			this.crash = await this.#watch.lastCrash();
			this.#gridCrashed = this.#watch.tooFine;
			if (suggested) this.gridSize = this.suggestedGrid.cells;
		}
		await this.keeper.start(new SavedWorlds());
	}

	/**
	 * Puts a saved world back on the map. If it cannot be opened, the status
	 * line says so, and the current world and the list stay as they are.
	 */
	async openSaved(key: string): Promise<void> {
		if (key === this.keeper.currentKey) return;
		const superseded = this.#ask();
		if (this.keeper.holds(key)) {
			if (!this.#mayReplace(key)) return;
			const back = this.keeper.putBack(key);
			this.#show(back.world);
			this.hasWorld = back.made;
			this.#followWorld();
			this.#watchWorld(false);
			this.bump((t) => t.status.backToWorld(back.world.metadata.name));
			return;
		}
		this.opening = true;
		this.bump((t) => t.status.openingSaved);
		try {
			const loaded = await worldSerializer.decode(await this.keeper.read(key));
			if (superseded() || !this.#mayReplace()) return;
			const opened = await this.keeper.open(key);
			if (superseded()) {
				opened.release?.();
				return;
			}
			this.#replaceWorld(loaded.world, { opened });
			this.opening = false;
			await this.#afterLoading(loaded);
		} catch (error) {
			if (!superseded()) this.bump((t) => t.errors.openFailed(importError(t, error)));
		} finally {
			if (!superseded()) this.opening = false;
		}
	}

	/** The selection and the size control follow the world that is now on the map. */
	#followWorld(): void {
		this.selection = null;
		const extent = this.#world.metadata.extent;
		const preset = presetMatching(extent);
		if (preset) {
			this.worldPreset = preset;
		} else {
			this.customSize = footprintOf(extent);
			this.worldPreset = 'custom';
		}
		this.gridSize = this.#gridSeen = gridResolution(this.#world);
	}

	/** Regenerates what was just put on the map, if its file asks for it, and says what it is. */
	async #afterLoading({ world, recordedHashes, upgraded }: LoadedWorld): Promise<void> {
		this.#followWorld();
		if (upgraded) {
			this.#upgraded = world;
			this.bump((t) => t.status.upgradingPlanet(world.metadata.name));
			await this.runAll();
		} else if (recordedHashes) {
			this.#recipe = { world, lastEdit: world.edits.at(-1), recordedHashes };
			this.bump((t) => t.status.loadingRecipe(world.metadata.name));
			await this.runAll();
		} else {
			this.#watchWorld(false);
			this.bump((t) => t.status.loadedWorld(world.metadata.name));
		}
	}

	/**
	 * What to say of a planet from before planets reached their poles, once it
	 * is regenerated. Null when none is waiting.
	 */
	#upgradeReport(world: World, results: readonly StepRunResult[]): Say | null {
		// The run may be of the world that was open before it.
		if (this.#upgraded !== world) return null;
		this.#upgraded = null;
		const lost = results.reduce((sum, r) => sum + r.lostEdits, 0);
		const { name } = world.metadata;
		return (t) => t.status.upgradedPlanet(name, lost);
	}

	/**
	 * What to say of a recipe once it is regenerated: which stages came out
	 * other than when it was saved. Null when no recipe is waiting, or when it
	 * was edited while it ran, since it is then meant to differ.
	 */
	#recipeReport(world: World): Say | null {
		const recipe = this.#recipe;
		// The run may be of the world that was open before it.
		if (recipe?.world !== world) return null;
		this.#recipe = null;
		if (world.edits.at(-1) !== recipe.lastEdit) return null;
		const { name } = world.metadata;
		const differ = compareWithRecorded(world, recipe.recordedHashes);
		if (differ.length === 0) return (t) => t.status.loadedRecipe(name);
		return (t) =>
			t.status.recipeDiffers(name, t.numbers.list(differ.map((id) => t.world.stages[id]!.label)));
	}

	// --- rivers ----------------------------------------------------------

	get selectedRiverEdgeId(): string | null {
		this.#track();
		return this.selection?.kind === 'riverEdge' ? this.selection.id : null;
	}

	get selectedRiverNodeId(): string | null {
		this.#track();
		return this.selection?.kind === 'riverNode' ? this.selection.id : null;
	}

	/**
	 * Every edge from the selection down to the sea.
	 *
	 * This is the point of holding rivers as a graph: "where does this water go"
	 * is a walk, not a spatial query.
	 */
	get riverPathToMouth(): string[] {
		this.#track();
		const rivers = this.#world.graphs.get(GRAPH_RIVERS);
		if (!rivers) return [];
		const selection = this.selection;
		let node: string | undefined;
		const path: string[] = [];
		if (selection?.kind === 'riverEdge' && rivers.hasEdge(selection.id)) {
			path.push(selection.id);
			node = rivers.target(selection.id);
		} else if (selection?.kind === 'riverNode' && rivers.hasNode(selection.id)) {
			node = selection.id;
		} else {
			return [];
		}
		const seen = new Set<string>();
		while (node && !seen.has(node)) {
			seen.add(node);
			const next = rivers.outEdges(node)[0];
			if (!next) break;
			path.push(next);
			node = rivers.target(next);
		}
		return path;
	}

	get riverStats() {
		this.#track();
		const rivers = this.#world.graphs.get(GRAPH_RIVERS);
		if (!rivers) return undefined;
		let sources = 0;
		let junctions = 0;
		let mouths = 0;
		let sinks = 0;
		let deltas = 0;
		let maxOrder = 0;
		let totalLength = 0;
		rivers.forEachNode((_id, attributes) => {
			if (attributes.kind === 'source') sources += 1;
			else if (attributes.kind === 'junction') junctions += 1;
			else if (attributes.kind === 'mouth') mouths += 1;
			else if (attributes.kind === 'sink') sinks += 1;
			else if (attributes.kind === 'delta') deltas += 1;
			if ((attributes.order as number) > maxOrder) maxOrder = attributes.order as number;
		});
		rivers.forEachEdge((_id, attributes) => {
			totalLength += attributes.length as number;
		});
		return {
			nodes: rivers.order,
			edges: rivers.size,
			sources,
			junctions,
			mouths,
			sinks,
			deltas,
			lakes: this.#world.graphs.get(GRAPH_LAKES)?.order ?? 0,
			maxOrder,
			totalLength
		};
	}

	// --- derived world data ----------------------------------------------

	/** The height field, or undefined until the elevation stage has run. */
	get heightField() {
		this.#track();
		return this.#world.fields.get(FIELD_HEIGHT);
	}

	/** The field the current view is showing, if it has been generated. */
	get shownField() {
		this.#track();
		switch (this.fieldLayer) {
			case 'elevation':
				return this.#world.fields.get(FIELD_HEIGHT);
			case 'temperature':
				return this.#world.fields.get(FIELD_TEMPERATURE);
			case 'summer':
				return this.#world.fields.get(FIELD_TEMPERATURE_SUMMER);
			case 'winter':
				return this.#world.fields.get(FIELD_TEMPERATURE_WINTER);
			case 'growingSeason':
				return this.#world.fields.get(FIELD_GROWING_SEASON);
			case 'moisture':
				return this.#world.fields.get(FIELD_MOISTURE);
			case 'biomes':
				return this.#world.fields.get(FIELD_BIOME);
			case 'tectonics':
				return this.#world.fields.get(FIELD_TECTONICS);
			case 'sediment':
				return this.#world.fields.get(FIELD_SEDIMENT);
			case 'deltaLand':
				return this.#world.fields.get(FIELD_DELTA_LAND);
			default:
				return undefined;
		}
	}

	/** Toggles a region between land and ocean and records it as an override. */
	toggleRegionLand(regionId: RegionId): void {
		const regions = this.#world.graphs.get(GRAPH_REGIONS);
		if (!regions?.hasNode(regionId)) return;
		const land = regions.getNodeAttribute(regionId, 'land') === true;
		this.#edit((t) => (land ? t.status.setToOcean(regionId) : t.status.setToLand(regionId)), {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId,
			land: !land
		});
		if (this.liveUpdate) void this.runAll();
	}
}

// The pipeline's row kernels run on threads here, unlike in Node.
installBrowserRowPool();
startStageWorkers();

export const editor = new EditorStore();

/** Component-side counterpart of the store's internal `#track`. */
export function trackWorld(): number {
	return editor.version;
}
export {
	STEPS,
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_REGIONS,
	ARTIFACT_LAND_MASK,
	ARTIFACT_HEIGHT,
	ARTIFACT_RIVERS
};
