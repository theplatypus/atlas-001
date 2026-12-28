import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import { setField } from '../../pipeline/patch.js';
import type { WorldPatch } from '../../pipeline/patch.js';
import { gridOf } from '../../fields/grid.js';
import {
	ARTIFACT_INTRAPLATE,
	ARTIFACT_LAND_MASK,
	ARTIFACT_SKELETON,
	ARTIFACT_TECTONICS,
	FIELD_HOTSPOT_RELIEF,
	FIELD_LAND_MASK,
	FIELD_PRECLIMATE_RUNOFF,
	FIELD_SUTURE_RELIEF,
	FIELD_TECTONICS,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../model/types.js';
import type { ReadonlyWorld } from '../../model/types.js';
import { getSkeletonGenerator } from '../../skeleton/generator.js';
import { ridgeAnchorIds, ridgeId, valleyAnchorIds, valleyId } from '../../skeleton/ids.js';
import { DEFAULT_SKELETON_PARAMS } from '../../skeleton/types.js';
import type { SkeletonInput, SkeletonOutput, SkeletonParams } from '../../skeleton/types.js';
import type { HeightParams } from '../height/types.js';
import { climateStep } from './climate.js';
import type { ClimateParams } from './climate.js';
import { heightStep } from './height.js';

const STEP_ID = 'skeleton';

/** A valley anchor, as stored in `skeletonValleys`. */
export interface ValleyAnchorAttributes {
	x: number;
	y: number;
	/** Bed elevation, metres. */
	z: number;
	/** Area drained, km². */
	area: number;
	/** How much ice ran here, 0 to 1. */
	glacial: number;
	/** Strahler order of the valley leaving this anchor downstream; 0 at an outlet. */
	order: number;
	/** Where water leaves the skeleton: such an anchor cannot be moved. */
	outlet?: true;
	/** Moved by hand. */
	moved?: true;
}

/** A ridge anchor, as stored in `skeletonRidges`. */
export interface RidgeAnchorAttributes {
	x: number;
	y: number;
	/** Crest elevation, metres. */
	z: number;
	/** Moved by hand. */
	moved?: true;
}

/**
 * The relief skeleton: the ridges and the connected valley tree mountains are
 * built from, at every scale.
 *
 * It reads the height stage's parameters as well as its own, since the
 * mountains it shapes are the ones the height stage would raise; changing
 * them regenerates the skeleton too. So does changing the climate's, since a
 * preliminary climate tells it where ice gathers and rivers run fullest. The kernel runs behind the
 * `SkeletonGenerator` boundary, in a worker in the browser.
 */
export const skeletonStep: GenerationStep<SkeletonParams> = {
	id: STEP_ID,
	label: 'Relief skeleton',
	description: 'Shapes the ranges into ridges and a tree of valleys, from the plates’ uplift.',
	inputs: [ARTIFACT_LAND_MASK, ARTIFACT_TECTONICS, ARTIFACT_INTRAPLATE],
	outputs: [ARTIFACT_SKELETON],
	contents: {
		[ARTIFACT_SKELETON]: {
			fields: [FIELD_PRECLIMATE_RUNOFF],
			graphs: [GRAPH_SKELETON_VALLEYS, GRAPH_SKELETON_RIDGES]
		}
	},
	paramInputs: [heightStep.id, climateStep.id],

	defaultParams: { ...DEFAULT_SKELETON_PARAMS },

	paramSpecs: [
		{
			key: 'erosion',
			label: 'Erosion',
			summary: 'How deeply running water cuts valleys below the mountain crests.',
			kind: 'number',
			min: 0,
			max: 3,
			step: 0.1
		},
		{
			key: 'glaciation',
			label: 'Glaciation',
			summary: 'How much glaciers carve valleys above the snowline into broad troughs.',
			kind: 'number',
			min: 0,
			max: 3,
			step: 0.1
		},
		{
			key: 'strikeAlignment',
			label: 'Strike alignment',
			summary: "How strongly a range's direction steers its valleys along it.",
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'variation',
			label: 'Variation',
			summary: 'How irregular valleys and ridges are: their bends, widths and crest heights.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'pointBudget',
			label: 'Point budget',
			summary: 'Most points the skeleton is worked out on; more is finer and slower.',
			scale: 'log',
			kind: 'number',
			min: 10_000,
			max: 400_000,
			step: 10_000
		},
		{
			key: 'snowline',
			label: 'Snowline',
			summary: 'What decides where glaciers grow: snowfall against melt, or latitude alone.',
			kind: 'choice',
			options: [
				{ value: 'climate', label: 'Climate' },
				{ value: 'latitude', label: 'Latitude' }
			]
		},
		{
			key: 'rainErosion',
			label: 'Rain-driven erosion',
			summary: 'How much wetter flanks are cut deeper; at 0 only the area drained counts.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		}
	],

	async run(world, params, context): Promise<WorldPatch> {
		const input = skeletonInput(world, params, context.seedNamespace);
		if (!input) {
			return {
				fieldChanges: [{ kind: 'removeField', fieldId: FIELD_PRECLIMATE_RUNOFF }],
				graphChanges: [
					{ kind: 'removeGraph', graphId: GRAPH_SKELETON_VALLEYS },
					{ kind: 'removeGraph', graphId: GRAPH_SKELETON_RIDGES }
				],
				counts: { valleyAnchors: 0, ridgeAnchors: 0 }
			};
		}
		const generator = getSkeletonGenerator();
		const output = await generator.generate(input);
		const { valleys, ridges } = skeletonGraphs(output);
		return {
			fieldChanges: [
				output.runoff
					? setField(
							FIELD_PRECLIMATE_RUNOFF,
							gridOf(output.runoff.grid),
							world.metadata.extent,
							output.runoff.data
						)
					: { kind: 'removeField', fieldId: FIELD_PRECLIMATE_RUNOFF }
			],
			graphChanges: [
				{ kind: 'replaceGraph', graphId: GRAPH_SKELETON_VALLEYS, graph: valleys },
				{ kind: 'replaceGraph', graphId: GRAPH_SKELETON_RIDGES, graph: ridges }
			],
			counts: {
				valleyAnchors: output.valleys.count,
				ridgeAnchors: output.ridges.count,
				points: output.pointCount
			},
			notes: [
				`${output.valleys.count} valley and ${output.ridges.count} ridge anchors from ${output.pointCount} points ${output.spacingKm.toFixed(1)} km apart, computed on the ${generator.label} in ${output.computeMs} ms`
			]
		};
	}
};

/** The kernel's input, from the world; undefined when there is no land mask. */
export function skeletonInput(
	world: ReadonlyWorld,
	params: SkeletonParams,
	seedNamespace: string
): SkeletonInput | undefined {
	const landMask = world.fields.get(FIELD_LAND_MASK);
	if (!landMask) return undefined;
	const tectonics = world.fields.get(FIELD_TECTONICS);
	const hotspot = world.fields.get(FIELD_HOTSPOT_RELIEF);
	const suture = world.fields.get(FIELD_SUTURE_RELIEF);
	const heightParams = {
		...heightStep.defaultParams,
		...(world.pipeline.stepParams[heightStep.id] ?? {})
	} as HeightParams;
	return {
		seed: world.metadata.seed,
		// The height stage's namespace: the terrain must be the height stage's own.
		heightSeed: seedNamespace.replace(/::skeleton$/, `::${heightStep.id}`),
		extent: world.metadata.extent,
		landMask: landMask.data,
		landMaskWidth: landMask.width,
		landMaskHeight: landMask.height,
		heightParams,
		params: { ...DEFAULT_SKELETON_PARAMS, ...params },
		// The climate stage's namespace: the same noise, so the same climate.
		climateSeed: seedNamespace.replace(/::skeleton$/, `::${climateStep.id}`),
		climateParams: {
			...climateStep.defaultParams,
			...(world.pipeline.stepParams[climateStep.id] ?? {})
		} as ClimateParams,
		...(tectonics
			? {
					tectonics: tectonics.data,
					tectonicsWidth: tectonics.width,
					tectonicsHeight: tectonics.height
				}
			: {}),
		...(hotspot && suture && hotspot.width === suture.width && hotspot.height === suture.height
			? {
					hotspotRelief: hotspot.data,
					sutureRelief: suture.data,
					intraplateWidth: hotspot.width,
					intraplateHeight: hotspot.height
				}
			: {})
	};
}

/** The stored graphs of a skeleton. */
export function skeletonGraphs(output: SkeletonOutput): { valleys: Graph; ridges: Graph } {
	const v = output.valleys;
	const valleys = new Graph({ type: 'directed' });
	valleys.setAttribute('spacingKm', output.spacingKm);
	valleys.setAttribute('storeArea', output.storeArea);
	const ids = valleyAnchorIds(v);
	for (let a = 0; a < v.count; a++) {
		const node: ValleyAnchorAttributes = {
			x: v.x[a]!,
			y: v.y[a]!,
			z: v.z[a]!,
			area: v.area[a]!,
			glacial: v.glacial[a]!,
			order: v.order[a]!,
			...(v.outlet[a] ? { outlet: true as const } : {})
		};
		valleys.addNode(ids[a]!, node);
	}
	for (let a = 0; a < v.count; a++) {
		const d = v.down[a]!;
		if (d < 0) continue;
		valleys.addDirectedEdgeWithKey(`${ids[a]}>${ids[d]}`, ids[a]!, ids[d]!, {
			valleyId: valleyId(ids[v.stem[a]!]!)
		});
	}

	const r = output.ridges;
	const ridges = new Graph({ type: 'undirected' });
	const rids = ridgeAnchorIds(r);
	for (let a = 0; a < r.count; a++) {
		const node: RidgeAnchorAttributes = { x: r.x[a]!, y: r.y[a]!, z: r.z[a]! };
		ridges.addNode(rids[a]!, node);
	}
	for (let l = 0; l < r.linkRidge.length; l++) {
		const p = rids[r.links[2 * l]!]!;
		const q = rids[r.links[2 * l + 1]!]!;
		if (ridges.hasEdge(p, q)) continue;
		const [first, second] = p < q ? [p, q] : [q, p];
		ridges.addUndirectedEdgeWithKey(`${first}~${second}`, first, second, {
			ridgeId: ridgeId(rids[r.linkRidge[l]!]!)
		});
	}
	return { valleys, ridges };
}
