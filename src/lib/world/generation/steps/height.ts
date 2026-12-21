import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_HEIGHT,
	ARTIFACT_INTRAPLATE,
	ARTIFACT_LAND_MASK,
	ARTIFACT_TECTONICS,
	ARTIFACT_REGIONS,
	ARTIFACT_SKELETON,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS,
	FIELD_HEIGHT,
	FIELD_ARC_RELIEF,
	FIELD_HOTSPOT_RELIEF,
	FIELD_ISLANDS,
	FIELD_SKELETON_BASE,
	FIELD_SKELETON_SHARE,
	FIELD_SKELETON_TARGET,
	FIELD_LAND_MASK,
	FIELD_SUTURE_RELIEF,
	FIELD_TECTONICS,
	GRAPH_REGIONS
} from '../../model/types.js';
import type { RegionAttributes } from './regions.js';
import { getHeightGenerator } from '../height/generator.js';
import type { HeightParams } from '../height/types.js';
import { DEFAULT_SKELETON_PARAMS } from '../../skeleton/types.js';
import { skeletonCurves } from '../../skeleton/curves.js';
import type { SkeletonParams } from '../../skeleton/types.js';
import { DEFAULT_GRID_RESOLUTION } from '../gridGeometry.js';

const STEP_ID = 'height';

export type { HeightParams };

/**
 * Phase 5 - elevation field.
 *
 * The field itself is produced behind the `HeightGenerator` boundary, which
 * runs in a Web Worker in the browser and inline everywhere else. This step
 * only marshals plain values across that boundary and folds the result back
 * into the world: it contains no terrain maths of its own.
 */
/** What the skeleton shaped the height from, in the order of `HeightOutput.skeleton`'s arrays. */
const SKELETON_FIELDS = [FIELD_SKELETON_TARGET, FIELD_SKELETON_BASE, FIELD_SKELETON_SHARE];

export const heightStep: GenerationStep<HeightParams> = {
	id: STEP_ID,
	label: 'Elevation',
	description: 'Generates the height field and summarises elevation per region.',
	inputs: [
		ARTIFACT_CONTROL_POINTS,
		ARTIFACT_REGIONS,
		ARTIFACT_LAND_MASK,
		ARTIFACT_TECTONICS,
		ARTIFACT_INTRAPLATE,
		ARTIFACT_SKELETON
	],
	outputs: [ARTIFACT_HEIGHT],
	contents: {
		[ARTIFACT_HEIGHT]: {
			fields: [
				FIELD_HEIGHT,
				FIELD_ISLANDS,
				FIELD_SKELETON_TARGET,
				FIELD_SKELETON_BASE,
				FIELD_SKELETON_SHARE
			]
		}
	},

	defaultParams: {
		resolution: DEFAULT_GRID_RESOLUTION,
		maxElevation: 7000,
		baseRelief: 1600,
		maxDepth: 4200,
		noiseScale: 9,
		octaves: 6,
		persistence: 0.5,
		lacunarity: 2,
		ridgeWeight: 0.55,
		coastFalloff: 2.5,
		shelfWidth: 5,
		reliefVariation: 0.7,
		reliefScale: 26,
		redistribution: 1.6,
		terraceStrength: 0.35,
		terraceSteps: 5,
		warpStrength: 2.5,
		warpScale: 20,
		tectonicInfluence: 0.75,
		trenchDepth: 3500,
		microRelief: 30,
		microScale: 1,
		hotspotRelief: 3000,
		hotspotIslands: true,
		arcVolcanoes: 4000,
		coastalIslands: 0.5,
		ancientRelief: 1500
	},

	paramSpecs: [
		{
			key: 'resolution',
			label: 'Grid resolution',
			summary: 'Cells along the longer side of the world, for the land mask and elevation alike.',
			unit: 'cells',
			scale: 'log',
			kind: 'number',
			min: 32,
			max: 2048,
			step: 32,
			help: 'Cells along the longer axis; the other follows the world aspect ratio. The land mask is drawn on the same grid.'
		},
		{
			key: 'maxElevation',
			label: 'Max elevation',
			summary: 'Height of the highest peaks, where plates collide hardest.',
			unit: 'm',
			kind: 'number',
			min: 100,
			max: 12000,
			step: 100,
			help: 'Height of the highest peaks, reached only where plates collide hardest. Raising it makes ranges taller, not the plains higher.'
		},
		{
			key: 'baseRelief',
			label: 'Upland relief',
			summary: 'Height of hills and plateaus away from plate boundaries.',
			unit: 'm',
			kind: 'number',
			min: 0,
			max: 5000,
			step: 50,
			help: 'Height of hills and plateaus away from plate boundaries. Calm provinces stay low plains whatever it is.'
		},
		{
			key: 'maxDepth',
			label: 'Max depth',
			summary: 'Depth of the deepest ocean floor.',
			unit: 'm',
			kind: 'number',
			min: 100,
			max: 11000,
			step: 100
		},
		{
			key: 'noiseScale',
			label: 'Terrain noise scale',
			summary: 'Size of the noise features in the relief; larger gives broader hills.',
			scale: 'log',
			kind: 'number',
			min: 1,
			max: 100,
			step: 1
		},
		{
			key: 'octaves',
			label: 'Terrain noise octaves',
			summary: 'Layers of finer detail in the terrain noise.',
			kind: 'number',
			min: 1,
			max: 10,
			step: 1
		},
		{
			key: 'persistence',
			label: 'Terrain noise persistence',
			summary: 'How much each finer layer of terrain noise counts against the one before.',
			kind: 'number',
			min: 0.1,
			max: 0.9,
			step: 0.05
		},
		{
			key: 'lacunarity',
			label: 'Terrain noise lacunarity',
			summary: 'How much finer each layer of terrain noise is than the one before.',
			kind: 'number',
			min: 1.2,
			max: 4,
			step: 0.1
		},
		{
			key: 'ridgeWeight',
			label: 'Ridge weight',
			summary: 'Blends rolling hills towards sharp ridged crests.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'Blends rolling fBm towards sharp ridged crests.'
		},
		{
			key: 'coastFalloff',
			label: 'Coast falloff',
			summary: 'Distance over which land rises from the shore, in world units.',
			kind: 'number',
			min: 0.5,
			max: 30,
			step: 0.5,
			help: 'World units over which land rises from the shore.'
		},
		{
			key: 'shelfWidth',
			label: 'Shelf width',
			summary: 'Width of the shallow shelf before the sea floor drops, in world units.',
			kind: 'number',
			min: 0.5,
			max: 30,
			step: 0.5
		},
		{
			key: 'reliefVariation',
			label: 'Relief variation',
			summary: 'Contrast between calm and rugged provinces; 0 makes terrain uniform.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'Contrast between calm and mountainous provinces. 0 gives uniform terrain everywhere.'
		},
		{
			key: 'reliefScale',
			label: 'Province scale',
			summary: 'Size of the calm and rugged provinces, in world units.',
			scale: 'log',
			kind: 'number',
			min: 2,
			max: 120,
			step: 1,
			help: 'Size of those provinces, in world units.'
		},
		{
			key: 'redistribution',
			label: 'Redistribution',
			summary: 'Exponent on land height; above 1 broadens plains and makes peaks rarer.',
			kind: 'number',
			min: 0.4,
			max: 3,
			step: 0.1,
			help: 'Exponent on land height. Above 1 broadens plains and makes peaks rarer.'
		},
		{
			key: 'terraceStrength',
			label: 'Terracing',
			summary: 'Steps calm provinces into flat-topped plateaus.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'Quantises calm provinces into plateaus with flat tops.'
		},
		{
			key: 'terraceSteps',
			label: 'Terrace steps',
			summary: 'How many plateau levels terracing makes.',
			kind: 'number',
			min: 2,
			max: 20,
			step: 1
		},
		{
			key: 'warpStrength',
			label: 'Domain warp',
			summary: 'Bends the noise so ranges stop looking like plain noise.',
			kind: 'number',
			min: 0,
			max: 15,
			step: 0.5,
			help: 'Displaces the sampling position so ranges stop looking like plain noise.'
		},
		{
			key: 'warpScale',
			label: 'Warp scale',
			summary: 'Size of the bends domain warp makes, in world units.',
			scale: 'log',
			kind: 'number',
			min: 2,
			max: 120,
			step: 1
		},
		{
			key: 'tectonicInfluence',
			label: 'Tectonic influence',
			summary: 'How strongly the plates raise ranges and decide where ground is rough.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'How strongly the plates shape the land: how high ranges rise where plates collide, and how much they rather than noise decide where ground is rough. At 0 there are no mountains, only upland relief.'
		},
		{
			key: 'trenchDepth',
			label: 'Trench depth',
			summary: 'Depth a full-strength subduction trench adds.',
			unit: 'm',
			kind: 'number',
			min: 0,
			max: 8000,
			step: 100,
			help: 'Depth a full-strength subduction trench adds.'
		},
		{
			key: 'microRelief',
			label: 'Micro-relief',
			summary: "Low rises and hollows that gather a plain's water into valleys.",
			unit: 'm',
			kind: 'number',
			min: 0,
			max: 200,
			step: 5,
			help: 'Low rises and hollows over the land, strongest on plains. They gather the water of a plain into valleys; at 0 plains are even ramps, drained by rows of parallel streams.'
		},
		{
			key: 'microScale',
			label: 'Micro-relief size',
			summary: 'Width of those rises and hollows, in world units.',
			kind: 'number',
			min: 0.2,
			max: 5,
			step: 0.1,
			help: 'How wide those rises are, in world units (degrees).'
		},
		{
			key: 'hotspotRelief',
			label: 'Hotspot relief',
			summary: 'Height of a hotspot volcano on land; at sea, of its seamount.',
			unit: 'm',
			kind: 'number',
			min: 0,
			max: 6000,
			step: 100,
			help: 'Height of the volcano a hotspot raises on land, on a broad swell, with older and lower ones along its track; at sea, seamounts. Scaled by tectonic influence; 0 for none.'
		},
		{
			key: 'hotspotIslands',
			label: 'Volcanic islands',
			summary: 'Lets hotspot and arc volcanoes rise from the sea where they outgrow the water.',
			kind: 'boolean',
			help: 'Lets a hotspot or arc volcano at sea rise above the sea where its cone, set on the sea floor, is taller than the water is deep: over shallow basins and at the young end of a chain. Older or deeper ones stay seamounts. Off, seamounts never break the surface.'
		},
		{
			key: 'coastalIslands',
			label: 'Coastal islands',
			summary: 'How much of the drowned relief off a coast rises into islands.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'How much of the relief drowned off a coast rises into islands: the peaks of the ground continued under the sea, within the inner half of the shelf, cut off from the mainland by a channel. Rugged coasts and active belts break up into archipelagos, calm plains coasts keep few. 0 for none.'
		},
		{
			key: 'arcVolcanoes',
			label: 'Arc volcanoes',
			summary: 'Height of the volcanoes behind a trench where two oceanic plates meet.',
			unit: 'm',
			kind: 'number',
			min: 0,
			max: 6000,
			step: 100,
			help: 'Height of the volcanoes raised behind a trench where two oceanic plates meet, on the plate that does not sink. With volcanic islands on, those taller than the water is deep rise into a broken chain of islands. Scaled by tectonic influence; 0 for none.'
		},
		{
			key: 'ancientRelief',
			label: 'Ancient range height',
			summary: 'Height of the worn-down old ranges along sutures of an earlier cycle.',
			unit: 'm',
			kind: 'number',
			min: 0,
			max: 4000,
			step: 50,
			help: 'Height of the worn-down old ranges along sutures, where the plates of an earlier cycle collided. Scaled by tectonic influence; 0 for none.'
		}
	],

	async run(world, params, context): Promise<WorldPatch> {
		const landMask = world.fields.get(FIELD_LAND_MASK);
		const regions = world.graphs.get(GRAPH_REGIONS);
		if (!landMask || !regions || regions.order === 0) {
			return {
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_HEIGHT },
					{ kind: 'removeField', fieldId: FIELD_ISLANDS },
					...SKELETON_FIELDS.map((fieldId) => ({ kind: 'removeField' as const, fieldId }))
				],
				counts: { cells: 0 }
			};
		}

		// Sites are ordered by sorted region id so the aggregates coming back can
		// be mapped straight onto the region nodes.
		const regionIds = regions.nodes().slice().sort();
		const sites = new Float64Array(regionIds.length * 2);
		regionIds.forEach((regionId, index) => {
			const attributes = regions.getNodeAttributes(regionId) as unknown as RegionAttributes;
			const [x, y] = attributes.site ?? attributes.centroid;
			sites[index * 2] = x;
			sites[index * 2 + 1] = y;
		});

		const tectonics = world.fields.get(FIELD_TECTONICS);
		const arcRelief = world.fields.get(FIELD_ARC_RELIEF);
		const hotspotRelief = world.fields.get(FIELD_HOTSPOT_RELIEF);
		const sutureRelief = world.fields.get(FIELD_SUTURE_RELIEF);
		const intraplate =
			hotspotRelief &&
			sutureRelief &&
			hotspotRelief.width === sutureRelief.width &&
			hotspotRelief.height === sutureRelief.height
				? {
						hotspotRelief: hotspotRelief.data,
						sutureRelief: sutureRelief.data,
						intraplateWidth: hotspotRelief.width,
						intraplateHeight: hotspotRelief.height
					}
				: {};
		const skeletonParams = {
			...DEFAULT_SKELETON_PARAMS,
			...(world.pipeline.stepParams.skeleton ?? {})
		} as SkeletonParams;
		const valleys = world.graphs.get(GRAPH_SKELETON_VALLEYS);
		const ridges = world.graphs.get(GRAPH_SKELETON_RIDGES);
		const skeleton =
			valleys && ridges
				? {
						curves: skeletonCurves(valleys, ridges),
						seed: world.metadata.seed,
						variation: skeletonParams.variation
					}
				: undefined;
		const generator = getHeightGenerator();
		const output = await generator.generate({
			seed: context.seedNamespace,
			extent: world.metadata.extent,
			landMask: landMask.data,
			landMaskWidth: landMask.width,
			landMaskHeight: landMask.height,
			params,
			sites,
			...(skeleton ? { skeleton } : {}),
			...(tectonics
				? {
						tectonics: tectonics.data,
						tectonicsWidth: tectonics.width,
						tectonicsHeight: tectonics.height,
						...(arcRelief &&
						arcRelief.width === tectonics.width &&
						arcRelief.height === tectonics.height
							? { arcRelief: arcRelief.data }
							: {})
					}
				: {}),
			...intraplate
		});

		let islandCells = 0;
		for (let i = 0; i < output.islands.length; i++) if (output.islands[i]) islandCells++;

		const graphChanges: GraphPatch[] = regionIds.map((regionId, index) => ({
			kind: 'setNodeAttributes' as const,
			graphId: GRAPH_REGIONS,
			nodeId: regionId,
			attributes: {
				elevation: {
					min: output.regionMin[index]!,
					mean: output.regionMean[index]!,
					max: output.regionMax[index]!
				}
			}
		}));

		return {
			fieldChanges: [
				{
					kind: 'setField',
					fieldId: FIELD_HEIGHT,
					width: output.width,
					height: output.height,
					extent: world.metadata.extent,
					data: output.data
				},
				{
					kind: 'setField',
					fieldId: FIELD_ISLANDS,
					width: output.width,
					height: output.height,
					extent: world.metadata.extent,
					data: Float32Array.from(output.islands)
				},
				...SKELETON_FIELDS.map((fieldId, k) => {
					const shaped = output.skeleton;
					if (!shaped) return { kind: 'removeField' as const, fieldId };
					return {
						kind: 'setField' as const,
						fieldId,
						width: output.width,
						height: output.height,
						extent: world.metadata.extent,
						data: [shaped.target, shaped.base, shaped.share][k]!
					};
				})
			],
			graphChanges,
			counts: {
				cells: output.width * output.height,
				islandCells: islandCells,
				minElevation: Math.round(output.min),
				maxElevation: Math.round(output.max)
			},
			notes: [
				`${output.width}x${output.height} grid, computed on the ${generator.label} in ${output.computeMs} ms`,
				...(output.octaves < params.octaves
					? [`${output.octaves} of ${params.octaves} octaves used; the rest are finer than a cell`]
					: [])
			]
		};
	}
};
