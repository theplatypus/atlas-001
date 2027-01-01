<script lang="ts">
	import * as maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	// MapLibre 6 looks for its worker next to its own module, which bundling
	// moves; the worker file is emitted as an asset and pointed to instead.
	import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
	import { onMount, untrack } from 'svelte';
	import { base } from '$app/paths';
	import { renderPlaceDetails } from '../placeDetails.js';
	import { RulerControl } from '../ruler.js';
	import { onMapSurface } from '../surface.js';
	import { relabelMap } from '../mapLabels.js';
	import { language } from '$i18n/language.svelte.js';
	import { editor, trackWorld } from '../stores/editorStore.svelte.js';
	import {
		biomeColor,
		biomeMapToGeoJSON,
		seaIceToGeoJSON,
		lakesToGeoJSON,
		coastlineToGeoJSON,
		platesToGeoJSON,
		intraplateToGeoJSON,
		motionFromArrowTip,
		controlPointsToGeoJSON,
		emptyCollection,
		regionAdjacencyToGeoJSON,
		regionsToGeoJSON,
		riverNodesToGeoJSON,
		riversToGeoJSON
	} from '$rendering/geojson.js';
	import {
		DEFAULT_CONTOURS,
		contourFeatures,
		linesNearPoles,
		stretchFeatures,
		traceContourLines
	} from '$rendering/contours.js';
	import { contourPaint } from '$rendering/contourPaint.js';
	import { viewLightDirections, viewLightPaint } from '$rendering/viewLight.js';
	import type { FeatureCollection } from '$rendering/geojson.js';
	import { SentData } from '$rendering/sentData.js';
	import { KEPT } from '$rendering/poles/capPicture.js';
	import { cutAtRims } from '$rendering/poles/capRim.js';
	import { PolarCaps } from '$rendering/poles/polarCaps.js';
	import { ContourTiles, STRETCH_LAYER, STRETCH_MAX_ZOOM } from '$rendering/tiles/contourTiles.js';
	import { TileService } from '$rendering/tiles/tileService.js';
	import { captureMap } from '$rendering/export/mapImage.js';
	import type { ImageScale } from '$rendering/export/mapImage.js';
	import {
		anchorOf,
		draggedHandles,
		incidentCurves,
		skeletonHandles,
		skeletonLayout
	} from '$rendering/skeletonHandles.js';
	import type { IncidentCurves, SkeletonAnchor } from '$rendering/skeletonHandles.js';
	import {
		ARTIFACT_HEIGHT,
		ARTIFACT_REGIONS,
		FIELD_LAKES,
		GRAPH_PLATES,
		GRAPH_REGIONS,
		spansGlobe
	} from '$world/model/types.js';
	import { storedLakes } from '$world/detail/index.js';
	import { onCubeSphere } from '$world/model/planetGrid.js';
	import type { WorldExtent } from '$world/model/types.js';
	import { MAX_PLATE_SPEED } from '$world/generation/steps/plates.js';
	import type { PlateAttributes } from '$world/generation/steps/plates.js';
	import {
		DELTA_LAND_RAMP,
		ELEVATION_RAMP,
		GROWING_SEASON_RAMP,
		MOISTURE_RAMP,
		SEDIMENT_RAMP,
		TECTONICS_RAMP,
		TEMPERATURE_RAMP,
		fieldPainter,
		rampColorizer,
		renderFieldImage,
		renderShadeImage,
		shadePainter,
		terrainExaggeration
	} from '$rendering/fieldImage.js';
	import { biomeByIndex } from '$world/biome/biomes.js';
	import type { ControlPointId, SkeletonAnchorId } from '$world/model/ids.js';
	import type { LineStringGeometry, PointGeometry } from '$world/geometry/geometry.js';

	const DEBUG_PALETTE = [
		'#2f5d8a',
		'#3f8368',
		'#8a6a2f',
		'#7b3f6b',
		'#356f7d',
		'#8a4438',
		'#4a5b93',
		'#5f7a35'
	];

	const ELEVATION_LAYER = 'elevation-raster';
	/** The 3D relief's elevation (DEM) tiles. */
	const TERRAIN_SOURCE = 'terrain-dem';
	/** The light over 3D relief: its source, on the same elevation, and its layer. */
	const LIGHT_SOURCE = 'light-dem';
	const LIGHT_LAYER = 'view-light';
	/** Relief and DEM tiles stop here: 256-pixel tiles one step past the last level of detail. */
	const RELIEF_MAX_ZOOM = 19;
	/** How far the map may tilt in 3D relief, and how far turning it on tilts it. */
	const MAX_PITCH = 75;
	const RAISED_PITCH = 55;

	/** Lets the map be tilted and rotated by mouse, touch and keyboard, or not at all. */
	function setTilting(target: maplibregl.Map, on: boolean): void {
		if (on) {
			target.dragRotate.enable();
			target.touchPitch.enable();
			target.touchZoomRotate.enableRotation();
			target.keyboard.enableRotation();
		} else {
			target.dragRotate.disable();
			target.touchPitch.disable();
			target.touchZoomRotate.disableRotation();
			target.keyboard.disableRotation();
		}
	}

	let container: HTMLDivElement;
	let map: maplibregl.Map | undefined;
	let resizeObserver: ResizeObserver | undefined;
	/**
	 * Right click drops a pin, and the details of the place under it sit
	 * above it; drag the pin and they follow, read live from the world. The
	 * pin stays while the map is used - a click elsewhere selects as usual -
	 * and goes when its details are closed or Escape is pressed.
	 */
	const detailsPopup = new maplibregl.Popup({
		closeButton: true,
		closeOnClick: false,
		maxWidth: '280px',
		className: 'place-details-popup',
		offset: {
			top: [0, 6],
			'top-left': [4, 6],
			'top-right': [-4, 6],
			bottom: [0, -34],
			'bottom-left': [4, -34],
			'bottom-right': [-4, -34],
			left: [12, -18],
			right: [-12, -18],
			center: [0, 0]
		}
	});
	let pin: maplibregl.Marker | undefined;
	/** The detail the map is showing at its current zoom, for the details and selection. */
	const shownDetail = () => {
		const detail = tiles?.detail;
		return detail && map ? { detail, level: detail.levelForZoom(map.getZoom()) } : undefined;
	};
	/** Close-zoom tiles from the world's detail; created once the map has loaded. */
	let tiles: TileService | undefined;
	let contourTiles: ContourTiles | undefined;
	/** What covers the globe above the latitude the tiles stop at. */
	let caps: PolarCaps | undefined;
	/** Bumped whenever the tiles' world changes, for whatever reads the detail. */
	let detailVersion = $state(0);
	/** The map's bearing when it last came to rest, which illuminated contours are lit for. */
	let bearing = $state(0);
	const ruler = new RulerControl(() => language.text);
	let pinFrame = 0;
	detailsPopup.on('close', () => {
		pin?.remove();
	});
	const pinElement = (): HTMLElement => {
		const element = document.createElement('div');
		element.className = 'place-pin';
		element.dataset.testid = 'place-pin';
		element.innerHTML =
			'<svg viewBox="0 0 24 32" width="24" height="32" aria-hidden="true">' +
			'<path d="M12 31s10-11.2 10-18.5C22 6.2 17.5 1.5 12 1.5S2 6.2 2 12.5C2 19.8 12 31 12 31z" ' +
			'fill="#ffd166" stroke="#1d2433" stroke-width="1.5"/>' +
			'<circle cx="12" cy="12.5" r="4" fill="#1d2433"/></svg>';
		return element;
	};
	/** Shows what the world knows about the place under the pin. */
	const describePin = (): void => {
		if (!map || !pin) return;
		const { lng, lat } = pin.getLngLat();
		detailsPopup
			.setLngLat([lng, lat])
			.setDOMContent(renderPlaceDetails(editor.describeAt(lng, lat, shownDetail()), language.text));
		if (!detailsPopup.isOpen()) detailsPopup.addTo(map);
		// The popup just made its close button anew.
		relabelMap(map, language.text);
	};
	const placePin = (lngLat: maplibregl.LngLat): void => {
		if (!map) return;
		if (!pin) {
			pin = new maplibregl.Marker({ element: pinElement(), draggable: true, anchor: 'bottom' });
			pin.on('drag', () => {
				// Once a frame at most: describing a place samples every field.
				if (pinFrame) return;
				pinFrame = requestAnimationFrame(() => {
					pinFrame = 0;
					describePin();
				});
			});
			pin.on('dragend', describePin);
		}
		pin.setLngLat(lngLat).addTo(map);
		describePin();
	};
	/** Escape lets go of the selection and closes the details. */
	const onKeyDown = (event: KeyboardEvent): void => {
		if (event.key !== 'Escape') return;
		const target = event.target as HTMLElement | null;
		if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
		// Escape in the wiki (or any other open dialog) is that dialog's.
		if (target?.closest('dialog[open]')) return;
		editor.clearSelection();
		detailsPopup.remove();
	};
	let onDragMove: (event: MouseEvent) => void = () => {};
	let onDragEnd: (event: MouseEvent) => void = () => {};
	let ready = $state(false);
	// Reactive so the control-point source re-syncs the moment a drag ends.
	/**
	 * What is being dragged: a control point or a river node. Its layer's source
	 * is frozen on preview data while the drag lasts.
	 */
	let dragging = $state<{
		kind: 'point' | 'riverNode' | 'plateTip' | 'hotspot' | 'skeletonAnchor';
		id: string;
	} | null>(null);
	/** A skeleton anchor being dragged, and the curves through it. */
	let skeletonDrag: { anchor: SkeletonAnchor; incident: IncidentCurves } | null = null;
	/** Where the drag started, so a click that never moved records no edit. */
	let dragOrigin: { x: number; y: number } | null = null;

	const regions = $derived.by(() => {
		trackWorld();
		return regionsToGeoJSON(editor.world);
	});
	const points = $derived.by(() => {
		trackWorld();
		return controlPointsToGeoJSON(editor.world);
	});
	const adjacency = $derived.by(() => {
		trackWorld();
		return editor.showAdjacency ? regionAdjacencyToGeoJSON(editor.world) : emptyCollection();
	});
	/**
	 * The region polygons on screen were computed from an older control point
	 * set. Until the stage re-runs, a cell can hold two points or none, so the
	 * map has to say so rather than look authoritative.
	 */
	const regionsStale = $derived(
		['dirty', 'error'].includes(editor.stateOf(ARTIFACT_REGIONS)) &&
			editor.world.graphs.has(GRAPH_REGIONS)
	);
	/**
	 * The elevation raster. Rebuilt only when the field or the shading options
	 * change - rasterising 256x256 pixels is cheap but not free.
	 */
	/**
	 * Layers drawn as vector shapes rather than a colour raster. For these the
	 * raster carries only the shading, laid translucently over sharp shapes.
	 */
	const vectorLayer = $derived(
		editor.fieldLayer === 'elevation' ? 'relief' : editor.fieldLayer === 'biomes' ? 'biomes' : null
	);
	/**
	 * Whether maps carry their own shading, lit from the north-west. In 3D
	 * relief they do not: the light that follows the view shades them all.
	 */
	const baked = $derived(editor.hillshade && !editor.terrain3d);
	/** What the raster is drawn from: a field and its colours, or the relief as bare shading. */
	const picture = $derived.by(() => {
		trackWorld();
		const layer = editor.fieldLayer;
		const field = editor.shownField;
		if (layer === 'none' || !field) return undefined;
		// The relief map shades itself from elevation tiles.
		if (vectorLayer === 'relief') return undefined;
		if (vectorLayer) {
			const relief = editor.heightField;
			return baked && relief ? { relief } : undefined;
		}
		// Every layer is shaded by the terrain, not by itself: a temperature or
		// biome map reads far better with the relief showing through.
		const options = {
			hillshade: baked,
			hillshadeStrength: 1.4,
			reliefField: editor.heightField,
			discrete: layer === 'biomes' || layer === 'deltaLand'
		};
		// Summer and winter share the temperature ramp on purpose: the point of
		// looking at them is to compare them, which a per-layer autoscale would
		// make impossible.
		const colorize =
			layer === 'temperature' || layer === 'summer' || layer === 'winter'
				? rampColorizer(TEMPERATURE_RAMP)
				: layer === 'growingSeason'
					? rampColorizer(GROWING_SEASON_RAMP)
					: layer === 'moisture'
						? rampColorizer(MOISTURE_RAMP)
						: layer === 'tectonics'
							? rampColorizer(TECTONICS_RAMP)
							: layer === 'sediment'
								? rampColorizer(SEDIMENT_RAMP)
								: layer === 'deltaLand'
									? rampColorizer(DELTA_LAND_RAMP)
									: layer === 'biomes'
										? (value: number) => biomeByIndex(value).color
										: rampColorizer(ELEVATION_RAMP);
		return { field, colorize, options };
	});
	const heightImage = $derived.by(() => {
		if (!picture) return undefined;
		return picture.relief
			? renderShadeImage(picture.relief)
			: renderFieldImage(picture.field, picture.colorize, picture.options);
	});
	/** The same picture place by place, for the poles. */
	const imagePainter = () => {
		if (!picture) return undefined;
		return picture.relief
			? shadePainter(picture.relief)
			: fieldPainter(picture.field, picture.colorize, picture.options);
	};
	// Always built: the land and water in it are the fills vector layers stand
	// on, whether or not the shoreline itself is being stroked.
	const coastline = $derived.by(() => {
		trackWorld();
		return coastlineToGeoJSON(editor.world);
	});
	const plates = $derived.by(() => {
		trackWorld();
		// Motion arrows come with the plates, and are the plates' handles.
		return editor.showPlates || editor.handles === 'plates'
			? platesToGeoJSON(editor.world)
			: emptyCollection();
	});
	const intraplate = $derived.by(() => {
		trackWorld();
		return editor.showIntraplate ? intraplateToGeoJSON(editor.world) : emptyCollection();
	});
	/** The hotspots as handles, drawn in hotspot mode whether or not the overlay is on. */
	const hotspotHandles = $derived.by(() => {
		trackWorld();
		if (editor.handles !== 'hotspots') return emptyCollection();
		const all = intraplateToGeoJSON(editor.world);
		return { ...all, features: all.features.filter((f) => f.properties?.part === 'hotspot') };
	});
	/**
	 * The relief skeleton's curves, as the terrain is carved from them: laid
	 * out once per world, in skeleton mode only. The handles drawn from it
	 * follow the part of the world in view.
	 */
	const skeleton = $derived.by(() => {
		trackWorld();
		return editor.handles === 'skeleton' ? skeletonLayout(editor.world) : undefined;
	});
	let skeletonView = $state<{ extent: WorldExtent; pixel: { x: number; y: number } } | null>(null);
	const skeletonFeatures = $derived(
		skeleton && skeletonView
			? skeletonHandles(skeleton, skeletonView.extent, skeletonView.pixel)
			: emptyCollection<LineStringGeometry | PointGeometry>()
	);
	const selectedHotspot = $derived(
		editor.selection?.kind === 'hotspot' ? editor.selection.id : null
	);
	const biomeMap = $derived.by(() => {
		trackWorld();
		return vectorLayer === 'biomes' ? biomeMapToGeoJSON(editor.world) : emptyCollection();
	});
	/** Sea ice on its own, drawn over maps that do not already show it. */
	const seaIce = $derived.by(() => {
		trackWorld();
		return editor.showSeaIce && vectorLayer !== 'biomes'
			? seaIceToGeoJSON(editor.world)
			: emptyCollection();
	});
	/**
	 * Contour lines are a way of looking at the terrain, not part of it: traced
	 * here from the height field, and traced again only when the field or the
	 * way they are drawn changes - not on every selection or edit that bumps
	 * the world.
	 */
	let contourCache: { key: unknown[]; lines: ReturnType<typeof traceContourLines> } | undefined;
	const contourLines = $derived.by(() => {
		trackWorld();
		const field = editor.heightField;
		if (!editor.showContours || !field) return undefined;
		const key = [
			field,
			editor.world.fields.get(FIELD_LAKES),
			editor.contourInterval,
			editor.contourSimplify,
			editor.extent
		];
		if (!contourCache || key.some((k, i) => k !== contourCache!.key[i])) {
			contourCache = {
				key,
				lines: traceContourLines(
					field,
					{
						...DEFAULT_CONTOURS,
						// One interval on land and at sea, as the menu says.
						interval: editor.contourInterval,
						depthInterval: editor.contourInterval,
						simplify: editor.contourSimplify
					},
					storedLakes(editor.world)
				)
			};
		}
		return contourCache.lines;
	});
	const contours = $derived(contourLines ? contourFeatures(contourLines) : emptyCollection());
	/** The lines when they are drawn illuminated, cut by aspect: see `ContourTiles`. */
	const litContourLines = $derived(
		editor.contourStyle === 'illuminated' ? contourLines : undefined
	);
	/** Those that the poles' caps draw. */
	const polarStretches = $derived(
		litContourLines ? stretchFeatures(linesNearPoles(litContourLines, KEPT)) : emptyCollection()
	);
	const rivers = $derived.by(() => {
		trackWorld();
		return editor.showRivers ? riversToGeoJSON(editor.world) : emptyCollection();
	});
	const riverNodes = $derived.by(() => {
		trackWorld();
		return editor.showRivers && editor.handles === 'rivers'
			? riverNodesToGeoJSON(editor.world)
			: emptyCollection();
	});
	const lakes = $derived.by(() => {
		trackWorld();
		return editor.showLakes ? lakesToGeoJSON(editor.world) : emptyCollection();
	});
	/**
	 * Smallest stream order worth drawing when the whole world is in view.
	 *
	 * Detail density is constant across world sizes, so a planet genuinely has
	 * tens of thousands of streams where a region has hundreds. Drawing every
	 * headwater at planet zoom mats the land in blue and says nothing. The data
	 * keeps all of it; the map shows what is legible, and the threshold drops as
	 * you zoom in. A small network is never filtered.
	 */
	const orderFloor = $derived.by(() => {
		const segments = editor.riverStats?.edges ?? 0;
		if (segments > 8000) return 3;
		if (segments > 2500) return 2;
		return 1;
	});
	const selectedRiverEdge = $derived(editor.selectedRiverEdgeId);
	const selectedRiverNode = $derived(editor.selectedRiverNodeId);
	const riverPath = $derived(editor.riverPathToMouth);
	const selectedRegion = $derived(editor.selectedRegionId);
	const selectedPoint = $derived(editor.selectedControlPointId);
	const neighborRegions = $derived.by(() => {
		trackWorld();
		const id = editor.selectedRegionId;
		const graph = editor.world.graphs.get(GRAPH_REGIONS);
		if (!id || !graph?.hasNode(id)) return [] as string[];
		return graph.neighbors(id);
	});

	function debugColorExpression(): unknown {
		const expr: unknown[] = ['match', ['get', 'debugCategory']];
		DEBUG_PALETTE.forEach((color, index) => expr.push(index, color));
		expr.push('#20344f');
		return expr;
	}

	/** Region fill colour for the selected base layer. */
	function regionFillColor(): unknown {
		if (editor.baseLayer === 'debug') return debugColorExpression();
		if (editor.baseLayer === 'plate') return ['coalesce', ['get', 'plateColor'], '#20344f'];
		if (editor.baseLayer === 'land') {
			return [
				'case',
				['==', ['get', 'land'], true],
				'#3f6b46',
				['==', ['get', 'land'], false],
				'#16304f',
				'#20344f'
			];
		}
		return '#20344f';
	}

	/**
	 * Regions are drawn semi-transparent over the elevation raster so both read
	 * at once; with no raster underneath they can be opaque.
	 */
	function regionFillOpacity(): number {
		if (regionsStale) return 0.28;
		// Vector relief and biomes already draw land, sea and biome exactly; a
		// whole-cell tint on top would contradict the coast they trace. Only the
		// debug colours, which say something they do not, stay.
		// "None" draws no fill, only the borders. Any other colouring was asked
		// for, so it shows, translucent over whatever field is underneath.
		if (editor.baseLayer === 'plain') return editor.fieldLayer === 'none' ? 0.75 : 0;
		if (vectorLayer) return 0.45;
		if (editor.fieldLayer !== 'none' && heightImage) return 0.35;
		return 0.75;
	}

	/** How much of the pane's shorter side a planet fills: as the placeholder globe does. */
	const GLOBE_SHARE = 200 / 260;

	/**
	 * Frames the world, whatever size and shape it is now.
	 *
	 * Fitting the bounds of a whole planet on a globe puts the camera right up
	 * against the surface, because the extent is the entire sphere. A planet
	 * wants to be seen from far enough away to be a planet.
	 */
	function fitWorld(target: maplibregl.Map, extent: typeof editor.world.metadata.extent): void {
		if (editor.globeView && spansGlobe(extent)) {
			// The zoom is derived from the pane rather than hard-coded: it has to
			// work in a narrow side-by-side window as well as a wide one.
			const container = target.getContainer();
			const shortest = Math.min(container.clientWidth, container.clientHeight);
			// The tile grid wraps round the equator, so the globe's radius is that
			// of a circle 512 * 2^zoom round. Seen from `eye` pixels above its
			// surface, a globe of radius r shows a disc of radius
			// eye * r / sqrt(eye^2 + 2 * eye * r); solved here for r.
			const disc = (shortest * GLOBE_SHARE) / 2;
			const halfView = (target.getVerticalFieldOfView() * Math.PI) / 360;
			const eye = container.clientHeight / 2 / Math.tan(halfView);
			const radius = disc ** 2 / eye + Math.hypot(disc ** 2 / eye, disc);
			const zoom = Math.max(0, Math.log2((2 * Math.PI * radius) / 512));
			target.jumpTo({ center: [0, 0], zoom });
			return;
		}
		target.fitBounds(
			[
				[extent.minX, extent.minY],
				[extent.maxX, extent.maxY]
			],
			{ padding: 24, duration: 0 }
		);
	}

	onMount(() => {
		const extent = editor.world.metadata.extent;
		maplibregl.setWorkerUrl(maplibreWorkerUrl);
		map = new maplibregl.Map({
			container,
			// No external basemap: the generated world is the only source of truth.
			style: {
				version: 8,
				// Glyphs for text, served by the app itself: never another origin.
				// MapLibre needs an absolute template, its tokens left as they are.
				glyphs: `${location.origin}${base}/glyphs/{fontstack}/{range}.pbf`,
				sources: {},
				layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#0a0f1a' } }]
			},
			center: [(extent.minX + extent.maxX) / 2, (extent.minY + extent.maxY) / 2],
			zoom: 3,
			// Seen from straight above, north up, until 3D relief is turned on.
			maxPitch: 0,
			attributionControl: false,
			// Shift-click adds a control point or a hotspot. MapLibre's box zoom
			// takes every shift-press for itself and swallows the click after it.
			boxZoom: false
		});
		setTilting(map, false);
		// The compass and pitch only show in 3D relief (see the terrain effect).
		map.addControl(
			new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }),
			'bottom-right'
		);
		// Added after the zoom buttons, so it sits just above them.
		map.addControl(ruler, 'bottom-right');

		/** The motion a plate's arrow dragged to (lng, lat) stands for, capped. */
		const plateMotionAt = (
			plateId: string,
			lng: number,
			lat: number
		): { speed: number; heading: number } | undefined => {
			const plates = editor.world.graphs.get(GRAPH_PLATES);
			if (!plates?.hasNode(plateId)) return undefined;
			const plate = plates.getNodeAttributes(plateId) as unknown as PlateAttributes;
			const { speed, heading } = motionFromArrowTip(plate, lng, lat);
			return { speed: Math.min(speed, MAX_PLATE_SPEED), heading };
		};

		/** Pointer position in world coordinates, valid outside the canvas too. */
		const pointerLngLat = (event: MouseEvent): maplibregl.LngLat => {
			const rect = map!.getCanvas().getBoundingClientRect();
			return map!.unproject([event.clientX - rect.left, event.clientY - rect.top]);
		};

		onDragMove = (event: MouseEvent): void => {
			if (!map || !dragging) return;
			if (dragging.kind === 'plateTip') {
				// The arrow follows the cursor; the plates are only recomputed on
				// release.
				const { lng, lat } = pointerLngLat(event);
				const motion = plateMotionAt(dragging.id, lng, lat);
				if (motion) {
					preview('plates', platesToGeoJSON(editor.world, { plateId: dragging.id, ...motion }));
				}
				return;
			}
			if (dragging.kind === 'skeletonAnchor') {
				// The anchor follows the cursor, and the curves through it bend to
				// follow over the terrain as it was; it is carved again on release.
				if (skeleton && skeletonDrag) {
					const { lng, lat } = pointerLngLat(event);
					const { anchor, incident } = skeletonDrag;
					preview(
						'skeleton-handles',
						draggedHandles(skeletonFeatures, skeleton, anchor, incident, lng, lat)
					);
				}
				return;
			}
			if (dragging.kind === 'hotspot') {
				// The hotspot follows the cursor; its track is traced again on release.
				const data = structuredClone(hotspotHandles);
				const feature = data.features.find((f) => f.properties?.hotspotId === dragging!.id);
				if (feature && feature.geometry.type === 'Point') {
					const { lng, lat } = pointerLngLat(event);
					feature.geometry.coordinates = [lng, lat];
					preview('hotspot-handles', data);
				}
				return;
			}
			const sourceId = dragging.kind === 'point' ? 'control-points' : 'river-nodes';
			const { lng, lat } = pointerLngLat(event);
			const data = structuredClone(dragging.kind === 'point' ? points : riverNodes);
			const feature = data.features.find((f) => f.id === dragging!.id);
			if (feature && feature.geometry.type === 'Point') {
				feature.geometry.coordinates = [lng, lat];
				preview(sourceId, data);
			}
		};

		onDragEnd = (event: MouseEvent): void => {
			window.removeEventListener('mousemove', onDragMove);
			window.removeEventListener('mouseup', onDragEnd);
			if (!map || !dragging) return;
			const { kind, id } = dragging;
			dragging = null;
			skeletonDrag = null;
			map.dragPan.enable();
			map.getCanvas().style.cursor = '';
			// A press and release in place is a click, handled - and toggled - by
			// the click handler. Only a real drag is an edit.
			const moved =
				dragOrigin !== null &&
				Math.hypot(event.clientX - dragOrigin.x, event.clientY - dragOrigin.y) > 3;
			dragOrigin = null;
			if (!moved) return;
			const { lng, lat } = pointerLngLat(event);
			// Regeneration happens on drag end, not on every mouse move. The world
			// clamps the position to the extent, so a release far outside the map is
			// still a well-defined edit.
			if (kind === 'point') {
				editor.moveControlPoint(id as ControlPointId, lng, lat);
				editor.selectControlPoint(id as ControlPointId);
			} else if (kind === 'plateTip') {
				const motion = plateMotionAt(id, lng, lat);
				if (motion) editor.setPlateMotion(id, motion.speed, motion.heading);
			} else if (kind === 'hotspot') {
				editor.moveHotspot(id, lng, lat);
			} else if (kind === 'skeletonAnchor') {
				editor.moveSkeletonAnchor(id as SkeletonAnchorId, lng, lat);
			} else {
				editor.moveRiverNode(id, lng, lat);
			}
		};

		// The map is created before the grid has laid the panel out, so MapLibre
		// would keep the initial (wrong) canvas size. Track the container instead
		// of relying on window resize events.
		resizeObserver = new ResizeObserver(() => map?.resize());
		resizeObserver.observe(container);

		map.on('load', () => {
			if (!map) return;
			map.resize();
			fitWorld(map, extent);

			// The relief tiles go in at the very bottom (see addRelief).
			map.addSource('coastline', { type: 'geojson', data: coastline });
			// Biomes, shown instead of relief: land biomes, run
			// a little out to sea, then the water drawn over them so they stop
			// exactly at the coast, then sea ice on the water. The land under
			// them only shows through hairline gaps where three biomes meet.
			map.addSource('biome-map', { type: 'geojson', data: biomeMap });
			map.addLayer({
				id: 'biome-land-base',
				type: 'fill',
				source: 'coastline',
				filter: ['==', ['get', 'part'], 'land'],
				layout: { visibility: 'none' },
				paint: { 'fill-color': biomeColor('grassland') }
			});
			map.addLayer({
				id: 'biome-land',
				type: 'fill',
				source: 'biome-map',
				filter: ['==', ['get', 'kind'], 'land'],
				paint: { 'fill-color': ['get', 'color'] }
			});
			map.addLayer({
				id: 'biome-water',
				type: 'fill',
				source: 'coastline',
				filter: ['==', ['get', 'part'], 'water'],
				layout: { visibility: 'none' },
				paint: { 'fill-color': biomeColor('ocean') }
			});
			map.addLayer({
				id: 'biome-ice',
				type: 'fill',
				source: 'biome-map',
				filter: ['==', ['get', 'kind'], 'ice'],
				paint: { 'fill-color': ['get', 'color'] }
			});
			map.addSource('regions', { type: 'geojson', data: regions, promoteId: 'regionId' });
			map.addSource('adjacency', { type: 'geojson', data: adjacency });
			map.addSource('control-points', { type: 'geojson', data: points, promoteId: 'pointId' });

			map.addLayer({
				id: 'region-fill',
				type: 'fill',
				source: 'regions',
				paint: { 'fill-color': '#20344f', 'fill-opacity': 0.75 }
			});
			// Sea ice over every map but the biomes, which draw it themselves: above
			// the field raster and the region tint, beneath the borders.
			map.addSource('sea-ice', { type: 'geojson', data: seaIce });
			map.addLayer({
				id: 'sea-ice',
				type: 'fill',
				source: 'sea-ice',
				filter: ['!=', ['get', 'part'], 'edge'],
				paint: {
					'fill-color': biomeColor('seaIce'),
					'fill-opacity': 0.85,
					// It would smooth both sides of a cut, and so draw it.
					'fill-antialias': false
				}
			});
			// Not the outline of the area, which on a planet is cut open to the pole.
			map.addLayer({
				id: 'sea-ice-edge',
				type: 'line',
				source: 'sea-ice',
				filter: ['!=', ['get', 'part'], 'area'],
				paint: { 'line-color': '#ffffff', 'line-opacity': 0.85 }
			});
			map.addLayer({
				id: 'region-neighbor',
				type: 'fill',
				source: 'regions',
				filter: ['in', ['get', 'regionId'], ['literal', []]],
				paint: { 'fill-color': '#d98b3a', 'fill-opacity': 0.45 }
			});
			map.addLayer({
				id: 'region-selected',
				type: 'fill',
				source: 'regions',
				filter: ['==', ['get', 'regionId'], ''],
				paint: { 'fill-color': '#5ac8fa', 'fill-opacity': 0.55 }
			});
			map.addLayer({
				id: 'region-line',
				type: 'line',
				source: 'regions',
				paint: { 'line-color': '#5b7699', 'line-width': 0.8 }
			});
			map.addLayer({
				id: 'region-hover-line',
				type: 'line',
				source: 'regions',
				filter: ['==', ['get', 'regionId'], ''],
				paint: { 'line-color': '#f4f1ea', 'line-width': 1.6, 'line-opacity': 0.85 }
			});
			map.addLayer({
				id: 'region-selected-line',
				type: 'line',
				source: 'regions',
				filter: ['==', ['get', 'regionId'], ''],
				paint: { 'line-color': '#9fe4ff', 'line-width': 2.4 }
			});
			// Biomes that follow region borders: each region in the biome most of
			// its land is, slotted in under the water so the coast still cuts
			// them, and outlined in its own colour so no seam shows between two
			// regions of the same biome.
			map.addLayer(
				{
					id: 'region-biome',
					type: 'fill',
					source: 'regions',
					filter: ['!=', ['get', 'landBiomeColor'], null],
					layout: { visibility: 'none' },
					paint: {
						'fill-color': ['get', 'landBiomeColor'],
						'fill-outline-color': ['get', 'landBiomeColor']
					}
				},
				'biome-water'
			);
			map.addLayer({
				id: 'adjacency-line',
				type: 'line',
				source: 'adjacency',
				paint: { 'line-color': '#7f96b8', 'line-width': 0.6, 'line-opacity': 0.6 }
			});
			// Contours, then the coast over them, then rivers over both: each
			// is drawn on top of what it would cross on a printed map.
			map.addSource('contours', {
				type: 'geojson',
				data: contours,
				// As the close-zoom tiles have. MapLibre's 128 pixels around every tile
				// more than double what it holds, for lines a few pixels wide.
				buffer: 8
			});
			map.addLayer({
				id: 'contour-line',
				type: 'line',
				source: 'contours',
				// Whole index lines are there only to carry height labels.
				filter: ['!=', ['get', 'label'], true],
				// Round caps: close up, lines come in stretches by how they face the light.
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: contourPaint(editor.contourStyle, bearing)
			});
			// The same lines cut by aspect, in place of the whole ones when they are
			// illuminated.
			contourTiles = new ContourTiles();
			map.addSource('contour-stretches', {
				type: 'vector',
				tiles: [contourTiles.url],
				maxzoom: STRETCH_MAX_ZOOM
			});
			map.addLayer({
				id: STRETCHES,
				type: 'line',
				source: 'contour-stretches',
				'source-layer': STRETCH_LAYER,
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: contourPaint(editor.contourStyle, bearing)
			});
			map.addLayer({
				id: 'coastline-line',
				type: 'line',
				source: 'coastline',
				filter: ['==', ['get', 'part'], 'shore'],
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#0d2238',
					'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 4, 1.2, 8, 2.4]
				}
			});
			map.addSource('plates', { type: 'geojson', data: plates });
			map.addLayer({
				id: 'plate-boundary',
				type: 'line',
				source: 'plates',
				filter: ['==', ['get', 'part'], 'boundary'],
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': ['get', 'color'],
					'line-opacity': 0.9,
					// Faster boundaries are drawn heavier.
					'line-width': [
						'interpolate',
						['linear'],
						['zoom'],
						1,
						['+', 1, ['*', 0.15, ['abs', ['get', 'closingRate']]]],
						6,
						['+', 2.5, ['*', 0.35, ['abs', ['get', 'closingRate']]]]
					],
					'line-dasharray': [
						'case',
						['==', ['get', 'kind'], 'transform'],
						['literal', [2, 1.5]],
						['literal', [1, 0]]
					]
				}
			});
			// Hotspots, the tracks their plates carried away, and the sutures
			// where old ranges stand: sutures dashed and muted under the
			// tracks, the hotspots on top.
			map.addSource('intraplate', { type: 'geojson', data: intraplate });
			map.addLayer({
				id: 'intraplate-suture',
				type: 'line',
				source: 'intraplate',
				filter: ['==', ['get', 'part'], 'suture'],
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': ['get', 'color'],
					'line-opacity': 0.85,
					'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.2, 6, 3],
					'line-dasharray': ['literal', [2, 1.5]]
				}
			});
			map.addLayer({
				id: 'intraplate-track',
				type: 'line',
				source: 'intraplate',
				filter: ['==', ['get', 'part'], 'track'],
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': ['get', 'color'],
					'line-opacity': 0.9,
					'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.5, 6, 3.5]
				}
			});
			map.addLayer({
				id: 'intraplate-hotspot',
				type: 'circle',
				source: 'intraplate',
				filter: ['==', ['get', 'part'], 'hotspot'],
				paint: {
					'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.5, 6, 7],
					'circle-color': ['get', 'color'],
					'circle-stroke-color': '#1d2433',
					'circle-stroke-width': 1.5
				}
			});
			map.addSource('rivers', { type: 'geojson', data: rivers, promoteId: 'edgeId' });
			map.addSource('river-nodes', { type: 'geojson', data: riverNodes, promoteId: 'nodeId' });

			// Downstream path first so the selected segment draws on top of it.
			map.addLayer({
				id: 'river-path',
				type: 'line',
				source: 'rivers',
				filter: ['in', ['get', 'edgeId'], ['literal', []]],
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: {
					'line-color': '#8fe3ff',
					'line-width': ['interpolate', ['linear'], ['zoom'], 2, 3.5, 6, 8],
					'line-opacity': 0.5
				}
			});
			map.addLayer({
				id: 'rivers',
				type: 'line',
				source: 'rivers',
				filter: ['!=', ['get', 'intermittent'], true],
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: {
					// Stream order reads better than raw discharge at map scale.
					'line-color': '#6fb6ea',
					// Width follows both order and zoom, so minor streams fade out
					// when the whole world is in view instead of matting the land.
					'line-width': [
						'interpolate',
						['linear'],
						['zoom'],
						2,
						['interpolate', ['linear'], ['get', 'order'], 1, 0.5, 3, 1.6, 6, 3.2],
						6,
						['interpolate', ['linear'], ['get', 'order'], 1, 1.4, 3, 4, 6, 7]
					]
				}
			});
			map.addLayer({
				id: 'rivers-intermittent',
				type: 'line',
				source: 'rivers',
				filter: ['==', ['get', 'intermittent'], true],
				layout: { 'line-join': 'round' },
				paint: {
					// Streams losing their water to dry ground: dashed, the usual
					// sign for a river that does not always run.
					'line-color': '#8cc6ea',
					'line-dasharray': [2, 1.5],
					// Width follows both order and zoom, so minor streams fade out
					// when the whole world is in view instead of matting the land.
					'line-width': [
						'interpolate',
						['linear'],
						['zoom'],
						2,
						['interpolate', ['linear'], ['get', 'order'], 1, 0.5, 3, 1.6, 6, 3.2],
						6,
						['interpolate', ['linear'], ['get', 'order'], 1, 1.4, 3, 4, 6, 7]
					]
				}
			});
			// Lakes over the rivers, which run into them and out of them from
			// inside, so each river meets the water exactly at the shore.
			map.addSource('lakes', { type: 'geojson', data: lakes, promoteId: 'lakeId' });
			map.addLayer({
				id: 'lake-fill',
				type: 'fill',
				source: 'lakes',
				paint: { 'fill-color': ['get', 'color'] }
			});
			map.addLayer({
				id: 'lake-line',
				type: 'line',
				source: 'lakes',
				paint: {
					'line-color': ['match', ['get', 'kind'], 'playa', '#b5a479', '#6fb6ea'],
					'line-width': 0.8
				}
			});
			// Index contours' heights, over the water they may cross and under
			// selections and handles.
			map.addLayer({
				id: 'contour-label',
				type: 'symbol',
				source: 'contours',
				filter: ['==', ['get', 'label'], true],
				layout: {
					visibility: editor.showContours && editor.contourLabels ? 'visible' : 'none',
					'symbol-placement': 'line',
					'symbol-spacing': 320,
					'text-max-angle': 25,
					'text-keep-upright': true,
					'text-padding': 4,
					'text-field': ['to-string', ['get', 'height']],
					'text-font': ['Noto Sans Regular'],
					'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 10, 12]
				},
				paint: {
					'text-color': ['case', ['==', ['get', 'kind'], 'depth'], '#2c5f8e', '#3f3220'],
					'text-halo-color': 'rgba(255, 255, 255, 0.75)',
					'text-halo-width': 1.2
				}
			});
			map.addLayer({
				id: 'river-selected',
				type: 'line',
				source: 'rivers',
				filter: ['==', ['get', 'edgeId'], ''],
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: {
					'line-color': '#ffd479',
					'line-width': ['interpolate', ['linear'], ['zoom'], 2, 2.4, 6, 5]
				}
			});
			map.addLayer({
				id: 'river-nodes',
				type: 'circle',
				source: 'river-nodes',
				paint: {
					// Nodes shrink out of the way at world zoom; at close range they
					// become the handles you click to walk the DAG.
					'circle-radius': [
						'interpolate',
						['linear'],
						['zoom'],
						2,
						['match', ['get', 'kind'], 'mouth', 1.8, 'junction', 1.1, 0.8],
						6,
						['match', ['get', 'kind'], 'mouth', 5, 'junction', 3.5, 2.5]
					],
					'circle-color': [
						'match',
						['get', 'kind'],
						'source',
						'#9fe4ff',
						'junction',
						'#ffd479',
						'mouth',
						'#ff9f6d',
						'#ffffff'
					],
					'circle-stroke-color': '#0a0f1a',
					'circle-stroke-width': 0.8
				}
			});
			map.addLayer({
				id: 'river-node-selected',
				type: 'circle',
				source: 'river-nodes',
				filter: ['==', ['get', 'nodeId'], ''],
				paint: {
					'circle-radius': 6,
					'circle-color': 'rgba(0,0,0,0)',
					'circle-stroke-color': '#ffd479',
					'circle-stroke-width': 2
				}
			});

			map.addLayer({
				id: 'control-points',
				type: 'circle',
				source: 'control-points',
				paint: {
					'circle-radius': 4,
					'circle-color': ['case', ['get', 'manual'], '#f0c674', '#e6edf6'],
					'circle-stroke-color': '#0a0f1a',
					'circle-stroke-width': 1
				}
			});
			map.addLayer({
				id: 'control-point-selected',
				type: 'circle',
				source: 'control-points',
				filter: ['==', ['get', 'pointId'], ''],
				paint: {
					'circle-radius': 7,
					'circle-color': 'rgba(0,0,0,0)',
					'circle-stroke-color': '#5ac8fa',
					'circle-stroke-width': 2
				}
			});

			map.on('mouseenter', 'control-points', () => {
				if (map) map.getCanvas().style.cursor = 'grab';
			});
			map.on('mouseleave', 'control-points', () => {
				if (map) map.getCanvas().style.cursor = '';
			});

			map.on('click', (event) => {
				// While the ruler is out, a click measures; it selects nothing.
				if (!map || ruler.active) return;
				// Sky above a tilted map's horizon is not a place.
				if (!onMapSurface(map, event.point)) return;
				// Shift-click adds what the handles shown edit: a hotspot in
				// hotspot mode, a control point otherwise.
				if (event.originalEvent.shiftKey) {
					if (editor.handles === 'hotspots') editor.addHotspot(event.lngLat.lng, event.lngLat.lat);
					// The skeleton's anchors are moved, never added.
					else if (editor.handles !== 'skeleton')
						editor.addControlPoint(event.lngLat.lng, event.lngLat.lat);
					return;
				}
				// Thin features first, then rivers, then the region underneath. A
				// small box makes river lines clickable without pixel precision.
				const box: [maplibregl.PointLike, maplibregl.PointLike] = [
					[event.point.x - 4, event.point.y - 4],
					[event.point.x + 4, event.point.y + 4]
				];
				// In the river view a river node beats a control point on the same
				// pixel, as it does for dragging.
				const pointsFirst = editor.handles !== 'rivers';
				// Skeleton anchors, then the curves: only drawn in skeleton mode.
				const hit =
					map.queryRenderedFeatures(box, { layers: ['skeleton-anchors'] })[0] ??
					map.queryRenderedFeatures(box, { layers: ['skeleton-valleys', 'skeleton-ridges'] })[0] ??
					map.queryRenderedFeatures(box, { layers: ['hotspot-handles'] })[0] ??
					map.queryRenderedFeatures(box, { layers: ['plate-tip', 'plate-arrow'] })[0] ??
					(pointsFirst
						? map.queryRenderedFeatures(box, { layers: ['control-points'] })[0]
						: undefined) ??
					map.queryRenderedFeatures(box, { layers: ['river-nodes'] })[0] ??
					map.queryRenderedFeatures(box, { layers: ['control-points'] })[0] ??
					map.queryRenderedFeatures(box, {
						layers: RIVER_LINES.flatMap((id) => [id, twinOf(id)]).filter((id) => map!.getLayer(id))
					})[0];
				// The region is the one whose border, as drawn at this zoom,
				// contains the click: read from the detail, not the stored fill.
				const shown = shownDetail();
				const clickedRegion =
					!hit && editor.showRegions
						? (shown?.detail.regionAt(event.lngLat.lng, event.lngLat.lat, shown.level) ??
							(map.queryRenderedFeatures(event.point, { layers: ['region-fill'] })[0]?.properties
								?.regionId as string | undefined))
						: undefined;
				if (!hit && clickedRegion) {
					const id = clickedRegion as `rg_${string}`;
					if (editor.isSelected('region', id)) editor.clearSelection();
					else editor.selectRegion(id);
					return;
				}
				if (!hit) {
					editor.clearSelection();
					return;
				}
				// Clicking what is already selected lets it go.
				const skeletonHit = hit.layer.id.startsWith('skeleton-');
				const valleyId = skeletonHit ? (hit.properties?.valleyId as string | undefined) : undefined;
				const ridgeId = skeletonHit ? (hit.properties?.ridgeId as string | undefined) : undefined;
				if (valleyId) {
					if (editor.isSelected('valley', valleyId)) editor.clearSelection();
					else editor.selectValley(valleyId);
				} else if (ridgeId) {
					if (editor.isSelected('ridge', ridgeId)) editor.clearSelection();
					else editor.selectRidge(ridgeId);
				} else if (skeletonHit) {
					editor.clearSelection();
				} else if (hit.layer.id === 'hotspot-handles') {
					const id = hit.properties?.hotspotId as string;
					if (editor.isSelected('hotspot', id)) editor.clearSelection();
					else editor.selectHotspot(id);
				} else if (hit.layer.id === 'plate-tip' || hit.layer.id === 'plate-arrow') {
					const id = hit.properties?.plateId as string;
					if (editor.isSelected('plate', id)) editor.clearSelection();
					else editor.selectPlate(id);
				} else if (hit.layer.id === 'control-points') {
					const id = hit.properties?.pointId as ControlPointId;
					if (editor.isSelected('controlPoint', id)) editor.clearSelection();
					else editor.selectControlPoint(id);
				} else if (hit.layer.id === 'river-nodes') {
					const id = hit.properties?.nodeId as string;
					if (editor.isSelected('riverNode', id)) editor.clearSelection();
					else editor.selectRiverNode(id);
				} else if (RIVER_LINES.some((id) => hit.layer.id === id || hit.layer.id === twinOf(id))) {
					const id = hit.properties?.edgeId as string;
					if (editor.isSelected('riverEdge', id)) editor.clearSelection();
					else editor.selectRiverEdge(id);
				} else {
					const id = hit.properties?.regionId as `rg_${string}`;
					if (editor.isSelected('region', id)) editor.clearSelection();
					else editor.selectRegion(id);
				}
			});

			// --- control point dragging ---
			// The drag is tracked on the window, not on the map. MapLibre only
			// reports mouse events over its own canvas, and the panels sit right
			// next to it: releasing the button over a panel would never end the
			// drag, leaving the point glued to the cursor, dragPan disabled and the
			// control-point layer frozen on its preview data for the rest of the
			// session.
			const startDrag = (
				kind: 'point' | 'riverNode' | 'plateTip' | 'hotspot' | 'skeletonAnchor',
				id: string,
				event: MouseEvent
			): void => {
				if (!map || ruler.active) return;
				dragging = { kind, id };
				dragOrigin = { x: event.clientX, y: event.clientY };
				map.dragPan.disable();
				map.getCanvas().style.cursor = 'grabbing';
				window.addEventListener('mousemove', onDragMove);
				window.addEventListener('mouseup', onDragEnd);
			};
			map.on('mousedown', 'control-points', (event) => {
				if (!map || event.originalEvent.shiftKey) return;
				// A river node under the same pixel wins: it is only drawn in the
				// river view, where it is what the user is working on.
				const box: [maplibregl.PointLike, maplibregl.PointLike] = [
					[event.point.x - 4, event.point.y - 4],
					[event.point.x + 4, event.point.y + 4]
				];
				if (
					map.getLayer('river-nodes') &&
					map.queryRenderedFeatures(box, { layers: ['river-nodes'] }).length > 0
				) {
					return;
				}
				event.preventDefault();
				const pointId = event.features?.[0]?.properties?.pointId as ControlPointId | undefined;
				if (pointId) startDrag('point', pointId, event.originalEvent);
			});
			// Plate motion arrows, drawn over everything so their tips can be
			// grabbed: the tip is a handle setting speed and heading together.
			map.addLayer({
				id: 'plate-arrow',
				type: 'line',
				source: 'plates',
				filter: ['==', ['get', 'part'], 'arrow'],
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': ['case', ['get', 'edited'], '#ffd166', '#f4f1ea'],
					'line-width': 2.2,
					'line-opacity': 0.9
				}
			});
			map.addLayer({
				id: 'plate-tip',
				type: 'circle',
				source: 'plates',
				filter: ['==', ['get', 'part'], 'tip'],
				paint: {
					'circle-radius': 4,
					'circle-color': ['case', ['get', 'edited'], '#ffd166', '#f4f1ea'],
					'circle-stroke-color': '#1d2433',
					'circle-stroke-width': 1.5
				}
			});
			map.on('mousedown', 'plate-tip', (event) => {
				if (!map) return;
				event.preventDefault();
				const plateId = event.features?.[0]?.properties?.plateId as string | undefined;
				if (plateId) startDrag('plateTip', plateId, event.originalEvent);
			});
			map.on('mouseenter', 'plate-tip', () => {
				if (map && !dragging && !ruler.active) map.getCanvas().style.cursor = 'grab';
			});
			map.on('mouseleave', 'plate-tip', () => {
				if (map && !dragging && !ruler.active) map.getCanvas().style.cursor = '';
			});

			// Hotspots as handles, over the plate arrows: drawn only in hotspot
			// mode, where they are dragged, clicked, and added by shift-click.
			map.addSource('hotspot-handles', {
				type: 'geojson',
				data: hotspotHandles,
				promoteId: 'hotspotId'
			});
			map.addLayer({
				id: 'hotspot-handles',
				type: 'circle',
				source: 'hotspot-handles',
				layout: { visibility: 'none' },
				paint: {
					'circle-radius': 6,
					'circle-color': ['case', ['get', 'manual'], '#ffd166', '#ff7a45'],
					'circle-stroke-color': '#1d2433',
					'circle-stroke-width': 1.5
				}
			});
			map.addLayer({
				id: 'hotspot-selected',
				type: 'circle',
				source: 'hotspot-handles',
				filter: ['==', ['get', 'hotspotId'], ''],
				layout: { visibility: 'none' },
				paint: {
					'circle-radius': 10,
					'circle-color': 'rgba(0,0,0,0)',
					'circle-stroke-color': '#5ac8fa',
					'circle-stroke-width': 2
				}
			});
			map.on('mousedown', 'hotspot-handles', (event) => {
				if (!map || event.originalEvent.shiftKey) return;
				event.preventDefault();
				const hotspotId = event.features?.[0]?.properties?.hotspotId as string | undefined;
				if (hotspotId) startDrag('hotspot', hotspotId, event.originalEvent);
			});
			map.on('mouseenter', 'hotspot-handles', () => {
				if (map && !dragging && !ruler.active) map.getCanvas().style.cursor = 'grab';
			});
			map.on('mouseleave', 'hotspot-handles', () => {
				if (map && !dragging && !ruler.active) map.getCanvas().style.cursor = '';
			});

			// The relief skeleton: ridges in orange, valleys in blue, wider as
			// they grow, and a handle on each anchor, larger where tributaries
			// join. Outlets, where water leaves it, are hollow: they stay put.
			map.addSource('skeleton-handles', { type: 'geojson', data: skeletonFeatures });
			map.addLayer({
				id: 'skeleton-ridges',
				type: 'line',
				source: 'skeleton-handles',
				filter: ['==', ['get', 'part'], 'ridge'],
				layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
				paint: { 'line-color': '#ff9f43', 'line-width': 1.6, 'line-opacity': 0.9 }
			});
			map.addLayer({
				id: 'skeleton-valleys',
				type: 'line',
				source: 'skeleton-handles',
				filter: ['==', ['get', 'part'], 'valley'],
				layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#4aa8ff',
					'line-width': ['interpolate', ['linear'], ['get', 'order'], 1, 1.2, 5, 3.2],
					'line-opacity': 0.9
				}
			});
			// The selected valley or ridge, under the handles.
			map.addLayer({
				id: 'skeleton-selected',
				type: 'line',
				source: 'skeleton-handles',
				filter: ['==', ['get', 'valleyId'], ''],
				layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
				paint: { 'line-color': '#ffd166', 'line-width': 6, 'line-opacity': 0.9 }
			});
			map.addLayer({
				id: 'skeleton-anchors',
				type: 'circle',
				source: 'skeleton-handles',
				filter: ['==', ['get', 'part'], 'anchor'],
				layout: { visibility: 'none' },
				paint: {
					'circle-radius': ['case', ['get', 'confluence'], 6, 3.5],
					'circle-color': [
						'case',
						['get', 'outlet'],
						'rgba(0,0,0,0)',
						['==', ['get', 'kind'], 'ridge'],
						'#ff9f43',
						'#4aa8ff'
					],
					'circle-stroke-color': ['case', ['get', 'outlet'], '#4aa8ff', '#1d2433'],
					'circle-stroke-width': 1.5
				}
			});
			map.on('mousedown', 'skeleton-anchors', (event) => {
				if (!map || event.originalEvent.shiftKey) return;
				const feature = event.features?.[0];
				const anchorId = feature?.properties?.anchorId as string | undefined;
				if (!anchorId || feature?.properties?.outlet === true || !skeleton) return;
				const anchor = anchorOf(skeleton, anchorId);
				if (!anchor) return;
				event.preventDefault();
				skeletonDrag = { anchor, incident: incidentCurves(editor.world, skeleton, anchorId) };
				startDrag('skeletonAnchor', anchorId, event.originalEvent);
			});
			map.on('mouseenter', 'skeleton-anchors', (event) => {
				if (!map || dragging || ruler.active) return;
				if (event.features?.[0]?.properties?.outlet === true) return;
				map.getCanvas().style.cursor = 'grab';
			});
			map.on('mouseleave', 'skeleton-anchors', () => {
				if (map && !dragging && !ruler.active) map.getCanvas().style.cursor = '';
			});
			// The handles shown follow the part of the world in view.
			const viewSkeleton = (): void => {
				if (!map) return;
				const bounds = map.getBounds();
				const canvas = map.getCanvas();
				const extent = {
					minX: bounds.getWest(),
					minY: bounds.getSouth(),
					maxX: bounds.getEast(),
					maxY: bounds.getNorth()
				};
				skeletonView = {
					extent,
					pixel: {
						x: (extent.maxX - extent.minX) / Math.max(1, canvas.clientWidth),
						y: (extent.maxY - extent.minY) / Math.max(1, canvas.clientHeight)
					}
				};
			};
			map.on('moveend', viewSkeleton);
			viewSkeleton();

			// River nodes are only drawn in the river view, so only draggable there.
			map.on('mousedown', 'river-nodes', (event) => {
				if (!map) return;
				event.preventDefault();
				const nodeId = event.features?.[0]?.properties?.nodeId as string | undefined;
				if (nodeId) startDrag('riverNode', nodeId, event.originalEvent);
			});
			map.on('mouseenter', 'river-nodes', () => {
				if (map && !dragging && !ruler.active) map.getCanvas().style.cursor = 'grab';
			});
			map.on('mouseleave', 'river-nodes', () => {
				if (map && !dragging && !ruler.active) map.getCanvas().style.cursor = '';
			});

			// Hovering a region outlines it, so it is clear what a click will
			// pick even where fills are transparent and only borders show.
			let hovered = '';
			const hover = (id: string): void => {
				if (!map || id === hovered) return;
				hovered = id;
				map.setFilter('region-hover-line', ['==', ['get', 'regionId'], id]);
			};
			const onHover = (event: maplibregl.MapLayerMouseEvent) => {
				if (!map || dragging || ruler.active || !editor.showRegions) return;
				hover((event.features?.[0]?.properties?.regionId as string | undefined) ?? '');
				// Handles over the region keep their own grab cursor.
				if (map.getCanvas().style.cursor !== 'grab') map.getCanvas().style.cursor = 'pointer';
			};
			const onLeave = () => {
				if (!map) return;
				hover('');
				if (!dragging && !ruler.active) map.getCanvas().style.cursor = '';
			};
			map.on('mousemove', 'region-fill', onHover);
			map.on('mouseleave', 'region-fill', onLeave);

			// Right click: everything the world knows about the place under the
			// cursor, from the data rather than from what happens to be drawn.
			map.on('contextmenu', (event) => {
				if (!map) return;
				event.preventDefault();
				if (!onMapSurface(map, event.point)) return;
				placePin(event.lngLat);
			});

			addDetail(map);
			addCaps(map);
			// The same hover on the regions drawn from close-zoom tiles.
			map.on('mousemove', twinOf('region-fill'), onHover);
			map.on('mouseleave', twinOf('region-fill'), onLeave);
			map.on('rotate', turnLight);
			map.on('rotateend', () => {
				if (map) bearing = map.getBearing();
			});
			// Pinned details follow the zoom: they report what is drawn.
			map.on('zoomend', () => {
				if (pin && detailsPopup.isOpen()) describePin();
			});
			ready = true;
			if (tiles) editor.exports.map = { heights: tiles, capture };
			// Debug/test handle: lets end-to-end tests project world coordinates to
			// screen pixels so they can click and drag exact features. Read-only as
			// far as the world model is concerned.
			(window as unknown as { __atlas001Map?: maplibregl.Map }).__atlas001Map = map;
			// Likewise the detail the map shows, so tests can find places where it
			// differs from the stored world.
			(window as unknown as { __atlas001Detail?: () => unknown }).__atlas001Detail = () =>
				tiles?.detail;
			// And how long the worker took over the last tiles, for measuring.
			(window as unknown as { __atlas001TileTimings?: () => unknown }).__atlas001TileTimings = () =>
				tiles?.timings;
			// Whether the poles are drawn as the map stands.
			(window as unknown as { __atlas001Caps?: () => unknown }).__atlas001Caps = () =>
				caps?.settled;
		});

		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			detailsPopup.remove();
			if (pinFrame) cancelAnimationFrame(pinFrame);
			window.removeEventListener('mousemove', onDragMove);
			window.removeEventListener('mouseup', onDragEnd);
			delete (window as unknown as { __atlas001Map?: maplibregl.Map }).__atlas001Map;
			delete (window as unknown as { __atlas001Detail?: unknown }).__atlas001Detail;
			delete (window as unknown as { __atlas001TileTimings?: unknown }).__atlas001TileTimings;
			delete (window as unknown as { __atlas001Caps?: unknown }).__atlas001Caps;
			editor.exports.map = null;
			caps?.dispose();
			caps = undefined;
			contourTiles?.dispose();
			tiles?.dispose();
			tiles = undefined;
			resizeObserver?.disconnect();
			resizeObserver = undefined;
			map?.remove();
			map = undefined;
		};
	});

	/** What each source was last given. */
	const sent = new SentData();

	/** Gives a source its data, if that differs from what it has. */
	function setData(id: string, data: FeatureCollection): void {
		const source = map?.getSource(id) as maplibregl.GeoJSONSource | undefined;
		if (!source) return;
		// Untracked: `extent` follows the world's version, so every change of the
		// world would run the effects that call this, whatever they draw.
		const planet = untrack(() => onCubeSphere(editor.extent));
		const shown = planet ? cutAtRims(data) : data;
		if (!sent.take(id, shown)) return;
		source.setData(shown as never);
		caps?.changed();
	}

	/** Shows a drag under way. The source is given its own data again when it ends. */
	function preview(id: string, data: FeatureCollection): void {
		sent.forget(id);
		(map?.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data as never);
	}

	$effect(() => {
		if (!ready) return;
		if (dragging?.kind !== 'point') setData('control-points', points);
	});
	$effect(() => {
		if (!ready) return;
		setData('regions', regions);
	});
	$effect(() => {
		if (!ready) return;
		setData('adjacency', adjacency);
	});
	$effect(() => {
		if (!ready) return;
		setData('coastline', coastline);
	});
	$effect(() => {
		if (!ready) return;
		setData('biome-map', biomeMap);
	});
	$effect(() => {
		if (!ready || !map) return;
		const biomesShown = vectorLayer === 'biomes' ? 'visible' : 'none';
		const byRegion = vectorLayer === 'biomes' && editor.biomesFollowRegions;
		map.setLayoutProperty('biome-land-base', 'visibility', biomesShown);
		map.setLayoutProperty('biome-water', 'visibility', biomesShown);
		map.setLayoutProperty('biome-land', 'visibility', byRegion ? 'none' : 'visible');
		map.setLayoutProperty('region-biome', 'visibility', byRegion ? 'visible' : 'none');
		// Their stored shapes are only set while shown; the tiles always carry
		// them, so close up it is the layers that show or hide.
		const ice = (shown: boolean) => (editor.showSeaIce && shown ? 'visible' : 'none');
		map.setLayoutProperty('biome-ice', 'visibility', ice(vectorLayer === 'biomes'));
		for (const id of ['sea-ice', 'sea-ice-edge']) {
			map.setLayoutProperty(id, 'visibility', ice(vectorLayer !== 'biomes'));
		}
		for (const id of ['river-path', ...RIVER_LINES, 'river-selected']) {
			map.setLayoutProperty(id, 'visibility', editor.showRivers ? 'visible' : 'none');
		}
		for (const id of ['lake-fill', 'lake-line']) {
			map.setLayoutProperty(id, 'visibility', editor.showLakes ? 'visible' : 'none');
		}
		map.setLayoutProperty(
			'coastline-line',
			'visibility',
			editor.showCoastline ? 'visible' : 'none'
		);
	});
	$effect(() => {
		if (!ready) return;
		setData('sea-ice', seaIce);
	});
	$effect(() => {
		if (!ready) return;
		setData('contours', contours);
	});
	$effect(() => {
		if (!ready || !map || !contourTiles) return;
		// Untracked: `extent` follows the world's version, as in `setData`.
		const planet = untrack(() => onCubeSphere(editor.extent));
		const url = contourTiles.show(litContourLines, planet);
		(map.getSource('contour-stretches') as maplibregl.VectorTileSource).setTiles([url]);
		caps?.changed();
	});
	$effect(() => {
		if (!ready) return;
		if (dragging?.kind !== 'plateTip') setData('plates', plates);
	});
	$effect(() => {
		if (!ready) return;
		setData('rivers', rivers);
	});
	$effect(() => {
		if (!ready) return;
		setData('intraplate', intraplate);
	});
	$effect(() => {
		if (!ready) return;
		if (dragging?.kind !== 'hotspot') setData('hotspot-handles', hotspotHandles);
	});
	$effect(() => {
		if (!ready) return;
		if (dragging?.kind !== 'skeletonAnchor') setData('skeleton-handles', skeletonFeatures);
	});
	$effect(() => {
		if (!ready || !map) return;
		const selected = editor.selection;
		const filter =
			selected?.kind === 'valley'
				? ['all', ['==', ['get', 'part'], 'valley'], ['==', ['get', 'valleyId'], selected.id]]
				: selected?.kind === 'ridge'
					? ['all', ['==', ['get', 'part'], 'ridge'], ['==', ['get', 'ridgeId'], selected.id]]
					: ['==', ['get', 'part'], 'nothing'];
		map.setFilter('skeleton-selected', filter as maplibregl.FilterSpecification);
	});
	$effect(() => {
		if (!ready || !map) return;
		map.setFilter('hotspot-selected', [
			'==',
			['get', 'hotspotId'],
			selectedHotspot ?? ''
		] as maplibregl.FilterSpecification);
	});
	$effect(() => {
		if (!ready) return;
		setData('lakes', lakes);
	});
	// Svelte does not draw the map's buttons, the ruler or the pin and its
	// details: they are written again when the language changes.
	$effect(() => {
		const text = language.text;
		if (!ready || !map) return;
		relabelMap(map, text);
		ruler.relabel();
		if (pin && detailsPopup.isOpen()) untrack(describePin);
	});
	// The pinned details follow the world as it is regenerated or edited.
	$effect(() => {
		trackWorld();
		if (ready && pin && detailsPopup.isOpen()) untrack(describePin);
	});
	$effect(() => {
		if (!ready || !map) return;
		const floor = orderFloor;
		const atLeast = (order: number): unknown =>
			order <= 1 ? 1 : ['case', ['>=', ['get', 'order'], order], 1, 0];
		// A zoom expression has to be the outermost one in MapLibre, so the step
		// over zoom wraps the per-feature test rather than the other way round.
		const opacity = ['step', ['zoom'], atLeast(floor), 4, atLeast(floor - 1), 6, atLeast(1)];
		map.setPaintProperty('rivers', 'line-opacity', opacity as never);
		map.setPaintProperty('rivers-intermittent', 'line-opacity', opacity as never);
	});
	$effect(() => {
		if (!ready) return;
		if (dragging?.kind !== 'riverNode') setData('river-nodes', riverNodes);
	});
	$effect(() => {
		if (!ready || !map) return;
		const shown = editor.showRegions ? 'visible' : 'none';
		// A tint is a way of colouring the map, asked for on its own: it shows
		// whether or not the borders do. Borders, hover and selection are what
		// "Borders and selection" turns on and off.
		map.setLayoutProperty(
			'region-fill',
			'visibility',
			editor.showRegions || editor.baseLayer !== 'plain' ? 'visible' : 'none'
		);
		for (const layer of [
			'region-neighbor',
			'region-selected',
			'region-line',
			'region-hover-line',
			'region-selected-line'
		]) {
			map.setLayoutProperty(layer, 'visibility', shown);
		}
	});
	$effect(() => {
		if (!ready || !map) return;
		map.setFilter('river-selected', [
			'==',
			['get', 'edgeId'],
			selectedRiverEdge ?? ''
		] as maplibregl.FilterSpecification);
		map.setFilter('river-node-selected', [
			'==',
			['get', 'nodeId'],
			selectedRiverNode ?? ''
		] as maplibregl.FilterSpecification);
		map.setFilter('river-path', [
			'in',
			['get', 'edgeId'],
			['literal', riverPath]
		] as maplibregl.FilterSpecification);
	});
	$effect(() => {
		if (!ready || !map) return;
		const filter: maplibregl.FilterSpecification = [
			'==',
			['get', 'regionId'],
			selectedRegion ?? ''
		];
		map.setFilter('region-selected', filter);
		map.setFilter('region-selected-line', filter);
		map.setFilter('region-neighbor', [
			'in',
			['get', 'regionId'],
			['literal', neighborRegions]
		] as maplibregl.FilterSpecification);
		map.setFilter('control-point-selected', [
			'==',
			['get', 'pointId'],
			selectedPoint ?? ''
		] as maplibregl.FilterSpecification);
	});
	$effect(() => {
		if (!ready || !map) return;
		map.setPaintProperty('region-fill', 'fill-color', regionFillColor() as never);
		map.setPaintProperty('region-fill', 'fill-opacity', regionFillOpacity());
	});
	$effect(() => {
		if (!ready || !map) return;
		// Over the vector relief and biomes, which are light and busy, borders
		// are a dark hairline that reads on any colour; over the dark raster
		// and plain fills, the original light blue.
		map.setPaintProperty(
			'region-line',
			'line-color',
			regionsStale ? '#7d6a3f' : vectorLayer ? '#0e1622' : '#5b7699'
		);
		// Fading as the map zooms out: a planet's thousands of borders would
		// otherwise be a mesh drawn over the world rather than lines on it.
		map.setPaintProperty(
			'region-line',
			'line-opacity',
			vectorLayer && !regionsStale
				? ['interpolate', ['linear'], ['zoom'], 0.5, 0.12, 2, 0.3, 4, 0.5]
				: 1
		);
		map.setPaintProperty('region-line', 'line-dasharray', regionsStale ? [3, 2] : [1, 0]);
		// The selection tints lightly over a map, so what is selected still
		// shows its biome or relief.
		map.setPaintProperty('region-selected', 'fill-opacity', vectorLayer ? 0.25 : 0.55);
		map.setPaintProperty('region-neighbor', 'fill-opacity', vectorLayer ? 0.2 : 0.45);
	});
	/**
	 * The elevation raster layer is created on demand rather than seeded with a
	 * placeholder image: a MapLibre ImageSource that fails to decode its first
	 * image stays broken, so it must never be handed a dummy one.
	 */
	$effect(() => {
		if (!ready || !map) return;
		const image = heightImage;
		const hasLayer = Boolean(map.getLayer(ELEVATION_LAYER));
		if (!image) {
			if (hasLayer) {
				map.removeLayer(ELEVATION_LAYER);
				map.removeSource(ELEVATION_LAYER);
			}
			return;
		}
		if (hasLayer) {
			const source = map.getSource(ELEVATION_LAYER) as maplibregl.ImageSource;
			source.updateImage({ url: image.dataUrl, coordinates: image.coordinates });
			return;
		}
		map.addSource(ELEVATION_LAYER, {
			type: 'image',
			url: image.dataUrl,
			coordinates: image.coordinates
		});
		map.addLayer(
			{
				id: ELEVATION_LAYER,
				type: 'raster',
				source: ELEVATION_LAYER,
				paint: { 'raster-opacity': 1, 'raster-fade-duration': 0, 'raster-resampling': 'linear' }
			},
			// Always underneath the vector regions, and the light on 3D relief.
			LIGHT_LAYER
		);
	});
	/**
	 * Projection and world size are view-level concerns, so they are applied
	 * after the map exists rather than baked into its construction.
	 */
	$effect(() => {
		if (!ready || !map) return;
		const globe = editor.globeView;
		map.setProjection({ type: globe ? 'globe' : 'mercator' });
		// In globe mode the background layer is the surface of the sphere, so it
		// should read as deep ocean; on a flat map it is the void around the
		// world and stays dark.
		map.setPaintProperty('background', 'background-color', globe ? '#15365c' : '#0a0f1a');
	});
	/**
	 * The sky: on a globe, an atmosphere for the sphere to sit in; on a flat
	 * map tilted in 3D relief, a sky and horizon haze, so the far side of the
	 * map does not end in a black void; on a flat map seen from above, none.
	 */
	$effect(() => {
		if (!ready || !map) return;
		const globe = editor.globeView;
		const raised = editor.terrain3d;
		map.setSky(
			globe
				? {
						'sky-color': '#05080f',
						'horizon-color': '#22405f',
						'fog-color': '#05080f',
						'sky-horizon-blend': 0.5,
						'atmosphere-blend': 0.7
					}
				: raised
					? {
							'sky-color': '#0b1a30',
							'horizon-color': '#3d6286',
							'fog-color': '#1b2d45',
							'sky-horizon-blend': 0.6,
							'horizon-fog-blend': 0.5,
							'fog-ground-blend': 0.85,
							'atmosphere-blend': 0
						}
					: { 'atmosphere-blend': 0 }
		);
	});
	/**
	 * Layers that switch to close-zoom tiles past the world's detail
	 * threshold, and the tile layer each reads. Each gets a twin reading the
	 * `detail` source; the original stops at the threshold, the twin starts.
	 */
	const DETAIL_TWINS: Record<string, string> = {
		'biome-land-base': 'land',
		'biome-water': 'water',
		'region-fill': 'regions',
		'region-neighbor': 'regions',
		'region-selected': 'regions',
		'region-line': 'regions',
		'region-hover-line': 'regions',
		'region-selected-line': 'regions',
		'region-biome': 'regions',
		'contour-line': 'contours',
		'contour-label': 'contours',
		'coastline-line': 'shore',
		'river-path': 'rivers',
		rivers: 'rivers',
		'rivers-intermittent': 'rivers',
		'river-selected': 'rivers',
		'lake-fill': 'lakes',
		'lake-line': 'lakes',
		'sea-ice': 'seaIce',
		'sea-ice-edge': 'seaIce',
		'biome-ice': 'seaIce'
	};
	/** The far-zoom contours cut by aspect; close up, `contour-line`'s twin draws both styles. */
	const STRETCHES = 'contour-stretches';
	/** The layers that draw rivers, and that a click on one hits. */
	const RIVER_LINES = ['rivers', 'rivers-intermittent'];
	const twinOf = (id: string) => `${id}-detail`;

	/** The extent the relief source is bounded to. */
	let reliefExtent = '';
	const extentKey = (e: WorldExtent) => `${e.minX},${e.minY},${e.maxX},${e.maxY}`;

	/**
	 * The relief tiles' source, and the 3D relief's elevation (DEM) tiles on
	 * the same lattice, both bounded to the world so nothing is asked for
	 * beyond it. The DEM source asks for nothing until it raises the terrain.
	 */
	function addRelief(target: maplibregl.Map): void {
		if (!tiles) return;
		const e = editor.extent;
		reliefExtent = extentKey(e);
		target.addSource('relief-tiles', {
			type: 'raster',
			tiles: [tiles.reliefUrl(baked)],
			tileSize: 256,
			maxzoom: RELIEF_MAX_ZOOM,
			...(spansGlobe(e) ? {} : { bounds: [e.minX, e.minY, e.maxX, e.maxY] })
		});
		addTerrainSource(target);
		target.addLayer(
			{
				id: 'relief-raster',
				type: 'raster',
				source: 'relief-tiles',
				paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' }
			},
			'biome-land-base'
		);
	}

	/**
	 * The 3D relief's elevation (DEM) tiles, on the relief tiles' lattice and
	 * bounds, and the light over them. Re-made rather than re-pointed for a new world: MapLibre drops
	 * the answer to a DEM tile asked for again while its first request is
	 * still out, so re-pointing mid-regeneration could keep a half-built
	 * world's heights.
	 */
	function addTerrainSource(target: maplibregl.Map): void {
		if (!tiles) return;
		const e = editor.extent;
		const elevation = (url: string): maplibregl.RasterDEMSourceSpecification => ({
			type: 'raster-dem',
			tiles: [url],
			encoding: 'terrarium',
			tileSize: 256,
			maxzoom: RELIEF_MAX_ZOOM,
			...(spansGlobe(e) ? {} : { bounds: [e.minX, e.minY, e.maxX, e.maxY] })
		});
		target.addSource(TERRAIN_SOURCE, elevation(tiles.demUrl()));
		target.addSource(LIGHT_SOURCE, elevation(tiles.lightUrl()));
		// Over every map, under the regions' tint. Hidden, it asks for nothing:
		// see the light effect.
		target.addLayer(
			{
				id: LIGHT_LAYER,
				type: 'hillshade',
				source: LIGHT_SOURCE,
				layout: { visibility: 'none' },
				paint: viewLightPaint(target.getBearing())
			},
			'region-fill'
		);
	}

	/**
	 * Sets up close-zoom drawing: the tile service and its protocol, the
	 * vector and elevation sources, and a twin of each layer that switches to
	 * tiles. Every filter, paint or layout change later made to a layer is made
	 * to its twin too, so the rest of this component never needs to know.
	 */
	function addDetail(target: maplibregl.Map): void {
		tiles = new TileService();
		tiles.setWorld(editor.world, regionProps());
		target.addSource('detail', {
			type: 'vector',
			tiles: [tiles.vectorUrl(contourParam())],
			maxzoom: 18
		});
		addRelief(target);
		const style = target.getStyle().layers;
		for (const [id, sourceLayer] of Object.entries(DETAIL_TWINS)) {
			const index = style.findIndex((l) => l.id === id);
			const layer = style[index] as maplibregl.LayerSpecification & { source: string };
			const before = style[index + 1]?.id;
			const twin = { ...layer, id: twinOf(id), source: 'detail', 'source-layer': sourceLayer };
			// Close up, finer tributaries crinkle the contours every few pixels:
			// height labels may bend as far as MapLibre's default, or find no
			// stretch straight enough over a dissected range.
			if (id === 'contour-label' && 'layout' in twin) {
				twin.layout = { ...twin.layout, 'text-max-angle': 45 };
			}
			target.addLayer(twin as maplibregl.LayerSpecification, before);
		}
		for (const method of ['setFilter', 'setPaintProperty', 'setLayoutProperty'] as const) {
			const original = target[method].bind(target) as (id: string, ...rest: unknown[]) => unknown;
			(target as unknown as Record<string, unknown>)[method] = (id: string, ...rest: unknown[]) => {
				if (method === 'setLayoutProperty' && rest[0] === 'visibility' && leftOut?.has(id)) {
					leftOut.set(id, rest[1] as Visibility);
					return target;
				}
				const result = original(id, ...rest);
				if (id in DETAIL_TWINS && target.getLayer(twinOf(id))) original(twinOf(id), ...rest);
				// The poles light themselves, and leave out what follows the pointer.
				if (id !== LIGHT_LAYER && !POINTER_LAYERS.has(id)) caps?.changed();
				return result;
			};
		}
		applyDetailZoom(target);
	}

	type Visibility = maplibregl.VisibilitySpecification;
	/** What edits, selects or measures, and is no part of the map: images of it leave these out. */
	const TOOL_LAYERS = [
		'region-neighbor',
		'region-selected',
		'region-hover-line',
		'region-selected-line',
		'river-path',
		'river-selected',
		'river-nodes',
		'river-node-selected',
		'control-points',
		'control-point-selected',
		'plate-arrow',
		'plate-tip',
		'hotspot-handles',
		'hotspot-selected',
		'skeleton-ridges',
		'skeleton-valleys',
		'skeleton-selected',
		'skeleton-anchors',
		'ruler-casing',
		'ruler-line',
		'ruler-points'
	];
	/**
	 * While an image is made, the layers it leaves out, with whether each is to
	 * show after: what is asked of them meanwhile is kept here until then.
	 */
	let leftOut: Map<string, Visibility> | undefined;

	/** The map as it is on screen, as an image. */
	function capture(scale: ImageScale) {
		const target = map!;
		const setDensity = (density: number) => {
			if (!tiles || tiles.reliefDensity === density) return;
			tiles.reliefDensity = density;
			(target.getSource('relief-tiles') as maplibregl.RasterTileSource).setTiles([
				tiles.reliefUrl(baked)
			]);
		};
		return captureMap(target, {
			scale,
			prepare: () => {
				const held = new Map<string, Visibility>();
				for (const id of TOOL_LAYERS) {
					if (!target.getLayer(id)) continue;
					held.set(id, target.getLayoutProperty(id, 'visibility') ?? 'visible');
					target.setLayoutProperty(id, 'visibility', 'none');
				}
				leftOut = held;
				setDensity(scale);
				return () => {
					leftOut = undefined;
					for (const [id, visibility] of held) {
						if (target.getLayer(id)) target.setLayoutProperty(id, 'visibility', visibility);
					}
					setDensity(1);
				};
			},
			// The poles are drawn, and the raised ground has come to rest.
			settled: () => caps?.settled !== false && restTimer === undefined && easing === undefined,
			backdrop: getComputedStyle(document.body).backgroundColor,
			// Lets end-to-end tests stand in for a lesser graphics card.
			limit: (window as unknown as { __atlas001ImageLimit?: number }).__atlas001ImageLimit
		});
	}

	/** The layers that follow the pointer. */
	const POINTER_LAYERS = new Set(['region-hover-line', twinOf('region-hover-line')]);

	/** Draws the globe's poles, which no tile reaches, over every other layer. */
	function addCaps(target: maplibregl.Map): void {
		if (!tiles) return;
		const drawn: Record<string, () => object> = {
			coastline: () => coastline,
			'biome-map': () => biomeMap,
			regions: () => regions,
			adjacency: () => adjacency,
			'sea-ice': () => seaIce,
			contours: () => contours,
			'contour-stretches': () => polarStretches,
			plates: () => plates,
			intraplate: () => intraplate,
			rivers: () => rivers,
			lakes: () => lakes,
			'skeleton-handles': () => skeletonFeatures
		};
		caps = new PolarCaps({
			map: target,
			tiles,
			data: (source) => drawn[source]?.() as never,
			painter: imagePainter,
			reliefLayer: 'relief-raster',
			fieldLayer: ELEVATION_LAYER,
			overlayFrom: LIGHT_LAYER,
			skip: POINTER_LAYERS
		});
	}
	$effect(() => {
		if (!ready || !caps) return;
		void picture;
		void detailVersion;
		const options = {
			enabled: editor.globeView && onCubeSphere(editor.extent),
			shade: baked,
			lit: editor.terrain3d && editor.hillshade && editor.fieldLayer !== 'none',
			contourInterval: contourParam()
		};
		untrack(() => caps!.configure(options));
	});

	/** Contour interval asked of vector tiles: 0 when contours are off, so none are traced. */
	const contourParam = () => (editor.showContours ? editor.contourInterval : 0);

	/** Region feature properties for tiles, from the same adapter the regions source uses. */
	function regionProps(): Record<string, Record<string, unknown>> {
		const out: Record<string, Record<string, unknown>> = {};
		for (const feature of untrack(() => regions).features) {
			out[feature.properties.regionId as string] = feature.properties;
		}
		return out;
	}

	/** Splits each twinned layer at the world's detail threshold. */
	function applyDetailZoom(target: maplibregl.Map): void {
		const threshold = tiles?.detail?.thresholdZoom ?? 24;
		for (const id of Object.keys(DETAIL_TWINS)) {
			target.setLayerZoomRange(id, 0, threshold);
			target.setLayerZoomRange(twinOf(id), threshold, 24);
		}
		// Far out, the whole contours or the stretches: the other is out of its zooms.
		const [shown, hidden] =
			editor.contourStyle === 'illuminated'
				? [STRETCHES, 'contour-line']
				: ['contour-line', STRETCHES];
		target.setLayerZoomRange(shown, 0, threshold);
		target.setLayerZoomRange(hidden, 24, 24);
	}

	// Keep the tiles on the world on the map: a new version re-points both
	// sources, and a new extent rebuilds the bounded elevation source.
	$effect(() => {
		if (!ready || !map || !tiles) return;
		trackWorld();
		void regions;
		const changed = untrack(() => tiles!.setWorld(editor.world, regionProps()));
		if (!changed) return;
		untrack(() => {
			const target = map!;
			// The terrain lets go of its source while that is re-made for the new
			// world (see addTerrainSource); the terrain effect raises it again.
			target.setTerrain(null);
			target.removeSource(TERRAIN_SOURCE);
			target.removeLayer(LIGHT_LAYER);
			target.removeSource(LIGHT_SOURCE);
			if (extentKey(editor.extent) !== reliefExtent) {
				target.removeLayer('relief-raster');
				target.removeSource('relief-tiles');
				addRelief(target);
			} else {
				(target.getSource('relief-tiles') as maplibregl.RasterTileSource).setTiles([
					tiles!.reliefUrl(baked)
				]);
				addTerrainSource(target);
			}
			(target.getSource('detail') as maplibregl.VectorTileSource).setTiles([
				tiles!.vectorUrl(contourParam())
			]);
			applyDetailZoom(target);
			detailVersion += 1;
		});
	});
	// Tells once a large world is drawn, with the layers set above.
	$effect(() => {
		if (!ready || !map || !tiles || editor.busy || !editor.undrawn) return;
		trackWorld();
		const target = map;
		const tell = () => editor.worldDrawn();
		target.once('idle', tell);
		target.triggerRepaint();
		return () => void target.off('idle', tell);
	});
	// The light that follows the view, over any map in 3D relief.
	$effect(() => {
		if (!ready || !map || !tiles) return;
		// Re-applied when the elevation is re-made for a new world.
		void detailVersion;
		const lit = editor.terrain3d && editor.hillshade && editor.fieldLayer !== 'none';
		map.setLayoutProperty(LIGHT_LAYER, 'visibility', lit ? 'visible' : 'none');
	});
	/** Turns the light with the map: only its paint changes, and no tile is built. */
	const turnLight = () => {
		map?.setPaintProperty(
			LIGHT_LAYER,
			'hillshade-illumination-direction',
			viewLightDirections(map.getBearing())
		);
	};
	// A new contour style, or a turn once it ends, restyles the lines, far and
	// close (the twin follows).
	$effect(() => {
		if (!ready || !map) return;
		const paint = contourPaint(editor.contourStyle, bearing);
		for (const id of ['contour-line', STRETCHES]) {
			map.setPaintProperty(id, 'line-color', paint['line-color']);
			map.setPaintProperty(id, 'line-opacity', paint['line-opacity']);
			map.setPaintProperty(id, 'line-width', paint['line-width']);
		}
		applyDetailZoom(map);
	});
	// Height labels shown or hidden, far and close: nothing is traced again.
	$effect(() => {
		if (!ready || !map) return;
		map.setLayoutProperty(
			'contour-label',
			'visibility',
			editor.showContours && editor.contourLabels ? 'visible' : 'none'
		);
	});
	// A new contour interval, or contours turned on or off, re-asks for vector tiles.
	$effect(() => {
		if (!ready || !map || !tiles) return;
		const url = tiles.vectorUrl(contourParam());
		(map.getSource('detail') as maplibregl.VectorTileSource).setTiles([url]);
	});
	// The relief map from relief tiles, shaded or not as asked.
	$effect(() => {
		if (!ready || !map || !tiles) return;
		// Re-applied when the relief source is rebuilt for a new extent.
		void detailVersion;
		// Without elevation there is no relief: its tiles would be one flat
		// patch of lowland.
		const drawn =
			editor.fieldLayer === 'elevation' && editor.stateOf(ARTIFACT_HEIGHT) !== 'missing';
		map.setLayoutProperty('relief-raster', 'visibility', drawn ? 'visible' : 'none');
		(map.getSource('relief-tiles') as maplibregl.RasterTileSource).setTiles([
			tiles.reliefUrl(baked)
		]);
	});

	/**
	 * The raised map's exaggeration follows the zoom, once the camera is at
	 * rest. MapLibre holds the camera on the height of the ground it looks at
	 * while it moves, so ground that rose or sank under a moving camera would
	 * throw it up and down; and it takes no zoom expression for the
	 * exaggeration. So nothing changes while the camera moves.
	 *
	 * Once the camera has been still for `EXAGGERATION_REST_MS` - a wheel's
	 * clicks each end a move - the exaggeration eases to the zoom's over
	 * `EXAGGERATION_EASE_MS`, drawn in place frame by frame with the camera
	 * left alone, so only the relief rises or sinks. Then `setTerrain`, which
	 * rebuilds the terrain but not its tiles, brings elevation queries and
	 * picking up to date, and the camera is put back where it is - centre,
	 * zoom, pitch, bearing - on the rescaled ground before anything is drawn.
	 * A move during the ease stops it where it got to, and the next rest
	 * carries on from there.
	 */
	const EXAGGERATION_REST_MS = 250;
	const EXAGGERATION_EASE_MS = 400;
	/** Marks the ease's own camera moves, which neither stop nor restart it. */
	const OWN_MOVE = { exaggerationEase: true };
	const isOwnMove = (event?: object) =>
		!!event && (event as { exaggerationEase?: boolean }).exaggerationEase === true;
	let restTimer: ReturnType<typeof setTimeout> | undefined;
	let easing: number | undefined;
	const stopExaggeration = (event?: object) => {
		if (isOwnMove(event)) return;
		// The ground stays as it is under a moving camera: see `holdElevation`.
		tiles?.holdElevation(true);
		if (restTimer !== undefined) clearTimeout(restTimer);
		restTimer = undefined;
		if (easing !== undefined) {
			cancelAnimationFrame(easing);
			easing = undefined;
			map?.setCenterClampedToGround(true);
		}
	};
	/**
	 * Stretches the terrain in place. The heights MapLibre reads off the drawn
	 * tiles are stretched by a copy of the exaggeration that only `setTerrain`
	 * updates: left behind, they put sinking ground above the camera, which
	 * MapLibre then lifts out of it by changing its zoom.
	 */
	const stretchTerrain = (
		terrain: NonNullable<maplibregl.Map['terrain']>,
		exaggeration: number
	) => {
		terrain.exaggeration = exaggeration;
		(terrain.coverage as unknown as { exaggeration: number }).exaggeration = exaggeration;
		terrain.resetElevationCache();
	};
	const settleExaggeration = () => {
		const target = map;
		const live = target?.terrain;
		if (!target || !live) return;
		const from = live.exaggeration;
		const to = terrainExaggeration(target.getZoom());
		// `getTerrain` tells what `setTerrain` was last given, which an
		// interrupted ease leaves behind what is drawn.
		const settled = target.getTerrain()?.exaggeration === from;
		if (from === to && settled) return;
		// The ground's own height at the centre, before exaggeration: the
		// camera's centre rides on it as it rises or sinks.
		const ground = target.getCenterElevation() / from;
		const release = () => {
			easing = undefined;
			target.setCenterClampedToGround(true);
		};
		const finish = () => {
			const camera = {
				center: target.getCenter(),
				zoom: target.getZoom(),
				pitch: target.getPitch(),
				bearing: target.getBearing()
			};
			release();
			target.setTerrain({ source: TERRAIN_SOURCE, exaggeration: to });
			target.jumpTo(camera, OWN_MOVE);
		};
		const start = performance.now();
		// Unclamped, so MapLibre leaves the centre at the height given it
		// instead of putting it back on the ground it last measured.
		target.setCenterClampedToGround(false);
		const step = (now: number) => {
			if (!target.terrain || target.isMoving()) {
				release();
				return;
			}
			const t = Math.min(1, (now - start) / EXAGGERATION_EASE_MS);
			if (t >= 1) {
				finish();
				return;
			}
			const exaggeration = from + (to - from) * t * t * (3 - 2 * t);
			stretchTerrain(target.terrain, exaggeration);
			target.setCenterElevation(ground * exaggeration, OWN_MOVE);
			easing = requestAnimationFrame(step);
		};
		easing = requestAnimationFrame(step);
	};
	const restThenSettle = (event?: object) => {
		if (isOwnMove(event)) return;
		stopExaggeration();
		restTimer = setTimeout(() => {
			restTimer = undefined;
			tiles?.holdElevation(false);
			if (map && !map.isMoving()) settleExaggeration();
		}, EXAGGERATION_REST_MS);
	};

	/**
	 * 3D relief: the map raised by the DEM tiles, times the zoom's
	 * exaggeration, and tilting and rotating allowed only while it is on.
	 * Turning it on tilts the camera to show the relief; turning it off brings
	 * it back to straight above, north up.
	 */
	let raisedApplied = false;
	$effect(() => {
		if (!ready || !map || !tiles) return;
		// Re-applied when the DEM source is rebuilt for a new extent.
		void detailVersion;
		const raised = editor.terrain3d;
		const target = map;
		untrack(() => {
			target.off('movestart', stopExaggeration);
			target.off('moveend', restThenSettle);
			stopExaggeration();
			tiles?.holdElevation(false);
			target.setTerrain(
				raised
					? { source: TERRAIN_SOURCE, exaggeration: terrainExaggeration(target.getZoom()) }
					: null
			);
			if (raised) {
				target.on('movestart', stopExaggeration);
				target.on('moveend', restThenSettle);
			}
			target.getContainer().classList.toggle('terrain-off', !raised);
			if (raised === raisedApplied) return;
			raisedApplied = raised;
			if (raised) {
				target.setMaxPitch(MAX_PITCH);
				setTilting(target, true);
				if (target.getPitch() < 10) target.easeTo({ pitch: RAISED_PITCH, duration: 600 });
			} else {
				setTilting(target, false);
				target.easeTo({ pitch: 0, bearing: 0, duration: 400 });
				target.once('moveend', () => {
					if (!editor.terrain3d) target.setMaxPitch(0);
				});
			}
		});
	});

	let fittedExtent = '';
	$effect(() => {
		if (!ready || !map) return;
		// A new world can be a different size, so refit rather than leave the
		// camera pointing at where the old one used to be - but only when the
		// size actually changed, otherwise every edit would yank the view back
		// from wherever the user had panned to.
		const extent = editor.extent;
		// Switching between flat and globe reframes too: the two need very
		// different cameras for the same world.
		const key = `${extent.minX},${extent.minY},${extent.maxX},${extent.maxY},${editor.globeView}`;
		if (key === fittedExtent) return;
		fittedExtent = key;
		fitWorld(map, extent);
	});
	$effect(() => {
		if (!ready || !map) return;
		const visibility = editor.handles === 'regions' ? 'visible' : 'none';
		map.setLayoutProperty('control-points', 'visibility', visibility);
		map.setLayoutProperty('control-point-selected', 'visibility', visibility);
		const arrows = editor.handles === 'plates' ? 'visible' : 'none';
		map.setLayoutProperty('plate-arrow', 'visibility', arrows);
		map.setLayoutProperty('plate-tip', 'visibility', arrows);
		const hotspots = editor.handles === 'hotspots' ? 'visible' : 'none';
		map.setLayoutProperty('hotspot-handles', 'visibility', hotspots);
		map.setLayoutProperty('hotspot-selected', 'visibility', hotspots);
		const skeletonShown = editor.handles === 'skeleton' ? 'visible' : 'none';
		for (const id of [
			'skeleton-ridges',
			'skeleton-valleys',
			'skeleton-selected',
			'skeleton-anchors'
		]) {
			map.setLayoutProperty(id, 'visibility', skeletonShown);
		}
		map.setLayoutProperty('plate-boundary', 'visibility', editor.showPlates ? 'visible' : 'none');
	});
</script>

<div class="map" bind:this={container} data-testid="map"></div>

{#if regionsStale}
	<div class="stale" data-testid="stale-regions-banner" role="status">
		<span>{language.text.map.regionsStale}</span>
		<button onclick={() => editor.runAll()} disabled={editor.busy}
			>{language.text.map.regenerate}</button
		>
	</div>
{/if}

<style>
	.map {
		position: absolute;
		inset: 0;
	}
	.map :global(.maplibregl-ctrl-attrib) {
		display: none;
	}
	.stale {
		position: absolute;
		/* Under the row of buttons, which it is too wide to share. */
		top: 3.1rem;
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.35rem 0.4rem 0.35rem 0.7rem;
		background: rgba(10, 15, 26, 0.92);
		border: 1px solid #7d6a3f;
		border-radius: 4px;
		font-size: 0.76rem;
		color: #f0c674;
		white-space: nowrap;
	}

	/* The compass only means something on a map that can turn: in 3D relief. */
	.map:global(.terrain-off) :global(.maplibregl-ctrl-compass) {
		display: none;
	}
	:global(.ruler-button.active) {
		background: #ffd166 !important;
		color: #1d2433;
	}
	:global(.ruler-button) {
		display: flex !important;
		align-items: center;
		justify-content: center;
		color: #333;
	}
	:global(.ruler-label) {
		padding: 2px 7px;
		background: rgba(10, 15, 26, 0.92);
		border: 1px solid #ffd166;
		border-radius: 4px;
		color: #ffd166;
		font-size: 12px;
		font-weight: 600;
		white-space: nowrap;
		pointer-events: none;
	}
	:global(.place-pin) {
		cursor: grab;
		filter: drop-shadow(0 2px 3px rgb(0 0 0 / 0.5));
	}
	:global(.place-pin:active) {
		cursor: grabbing;
	}
	/* The details popup lives outside this component's DOM, so its styles are global. */
	:global(.place-details-popup .maplibregl-popup-content) {
		background: #101826;
		color: #d8e2f0;
		border: 1px solid #2a3a52;
		border-radius: 6px;
		padding: 10px 12px;
		font-size: 12px;
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.45);
	}
	:global(.place-details-popup .maplibregl-popup-tip) {
		border-top-color: #2a3a52;
		border-bottom-color: #2a3a52;
	}
	:global(.place-details-popup .maplibregl-popup-close-button) {
		color: #8fa3bf;
	}
	:global(.place-details h4) {
		margin: 6px 0 4px;
		font-size: 12px;
		color: #9fe4ff;
	}
	:global(.place-details h4:first-child) {
		margin-top: 0;
	}
	:global(.place-details dl) {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 2px 10px;
		margin: 0;
	}
	:global(.place-details dt) {
		color: #8fa3bf;
	}
	:global(.place-details dd) {
		margin: 0;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
</style>
