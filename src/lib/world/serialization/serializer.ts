import type { SerializedGraph } from 'graphology-types';
import type { GeometryId, GraphId } from '../model/ids.js';
import type { PipelineState, World, WorldMetadata } from '../model/types.js';
import type { WorldEdit } from '../model/edits.js';
import type { Geometry } from '../geometry/geometry.js';
import { GraphStore } from '../graph/graphStore.js';
import { GeometryStore } from '../geometry/geometryStore.js';
import { FieldStore, ScalarField } from '../fields/fieldStore.js';
import type { WorldExtent } from '../model/types.js';
import { ARTIFACT_SKELETON } from '../model/types.js';
import { invalidateDownstream } from '../pipeline/pipeline.js';

const SKELETON_STEP = 'skeleton';
const SKELETON_ARTIFACT = ARTIFACT_SKELETON;

export const FORMAT_VERSION = 1;

export interface SerializedScalarField {
	width: number;
	height: number;
	extent: WorldExtent;
	/** base64 of the little-endian Float32 buffer. */
	data: string;
}

export interface WorldDocument {
	formatVersion: number;
	metadata: WorldMetadata;
	graphs: Record<GraphId, SerializedGraph>;
	geometries: Record<GeometryId, Geometry>;
	fields: Record<string, SerializedScalarField>;
	pipeline: PipelineState;
	edits: WorldEdit[];
	generatedBy: { app: string; exportedAt: string };
}

/**
 * Encoding boundary.
 *
 * Everything in the app goes through this interface so the on-disk encoding can
 * change (MessagePack, chunked fields, ...) without touching the world model.
 */
export interface WorldSerializer {
	serialize(world: World): WorldDocument;
	deserialize(doc: unknown): World;
	stringify(world: World): string;
	parse(text: string): World;
}

function encodeFloat32(data: Float32Array): string {
	const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
	let binary = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

function decodeFloat32(encoded: string): Float32Array {
	const binary = atob(encoded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return new Float32Array(bytes.buffer);
}

export class JsonWorldSerializer implements WorldSerializer {
	serialize(world: World): WorldDocument {
		const fields: Record<string, SerializedScalarField> = {};
		for (const id of world.fields.ids()) {
			const field = world.fields.require(id);
			fields[id] = {
				width: field.width,
				height: field.height,
				extent: field.extent,
				data: encodeFloat32(field.data)
			};
		}
		return {
			formatVersion: FORMAT_VERSION,
			metadata: structuredClone(world.metadata),
			graphs: world.graphs.export(),
			geometries: world.geometries.export(),
			fields,
			pipeline: structuredClone(world.pipeline),
			edits: structuredClone(world.edits),
			generatedBy: { app: 'atlas-001', exportedAt: new Date().toISOString() }
		};
	}

	deserialize(input: unknown): World {
		const doc = input as WorldDocument;
		if (!doc || typeof doc !== 'object') throw new Error('World document is not an object');
		if (doc.formatVersion !== FORMAT_VERSION) {
			throw new Error(
				`Unsupported world format version ${doc.formatVersion} (expected ${FORMAT_VERSION})`
			);
		}
		const fields = new FieldStore();
		for (const [id, serialized] of Object.entries(doc.fields ?? {})) {
			fields.set(
				id,
				new ScalarField({
					width: serialized.width,
					height: serialized.height,
					extent: serialized.extent,
					data: decodeFloat32(serialized.data)
				})
			);
		}
		const pipeline = structuredClone(doc.pipeline);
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
		const metadata = structuredClone(doc.metadata);
		// Hotspots added by hand came later too: their ids start from 0.
		if (metadata?.counters) metadata.counters.manualHotspot ??= 0;
		const world: World = {
			metadata,
			graphs: GraphStore.import(doc.graphs ?? {}),
			geometries: GeometryStore.import(doc.geometries ?? {}),
			fields,
			pipeline,
			edits: structuredClone(doc.edits ?? [])
		};
		// A world saved before the skeleton existed has none: it is made on
		// the next run, and everything built on it is made again after it.
		if (pipeline && !pipeline.artifacts[SKELETON_ARTIFACT]) {
			pipeline.artifacts[SKELETON_ARTIFACT] = {
				id: SKELETON_ARTIFACT,
				state: 'missing',
				producedBy: SKELETON_STEP
			};
			invalidateDownstream(world, SKELETON_ARTIFACT);
		}
		return world;
	}

	stringify(world: World): string {
		return JSON.stringify(this.serialize(world), null, '\t');
	}

	parse(text: string): World {
		return this.deserialize(JSON.parse(text));
	}
}

export const worldSerializer: WorldSerializer = new JsonWorldSerializer();
