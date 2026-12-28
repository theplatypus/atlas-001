import { damaged, newer, notWorld } from './worldFileError.js';
import type { SerializedGraph } from 'graphology-types';
import type { ArtifactId, GeometryId, GraphId, StepId } from '../model/ids.js';
import type { PipelineState, World, WorldMetadata } from '../model/types.js';
import type { WorldEdit } from '../model/edits.js';
import type { Geometry } from '../geometry/geometry.js';
import { GraphStore } from '../graph/graphStore.js';
import { GeometryStore } from '../geometry/geometryStore.js';
import { FieldStore, ScalarField } from '../fields/fieldStore.js';
import { gridOf } from '../fields/grid.js';
import type { GridSpec } from '../fields/grid.js';
import type { WorldExtent } from '../model/types.js';
import { hashArtifact, orderedSteps } from '../pipeline/pipeline.js';
import {
	decodeText,
	encodeText,
	hasMagic,
	intact,
	openContainer,
	packContainer,
	parseExact,
	shuffle4,
	stringifyExact,
	type ChunkEntry,
	type ChunkInput
} from './container.js';
import { decodeGeometries, encodeGeometries } from './geometryCodec.js';
import { migrateLoaded } from './migrate.js';

/** The version of the JSON document. The binary file's is `CONTAINER_VERSION`. */
export const FORMAT_VERSION = 1;

/** What a file says of a field, besides its values. */
interface FieldShape {
	width: number;
	height: number;
	extent: WorldExtent;
	/** The grid it lies on. Left out for a longitude-latitude raster of that size and extent. */
	grid?: GridSpec;
}

export interface SerializedScalarField extends FieldShape {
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

/** What a save keeps: everything, or only what regenerates it. */
export type SaveKind = 'full' | 'recipe';

export interface LoadedWorld {
	world: World;
	kind: SaveKind;
	/**
	 * For a recipe, the hash of each artifact that was valid when it was saved:
	 * `compareWithRecorded` checks the regenerated world against them.
	 */
	recordedHashes?: Record<ArtifactId, string>;
	/** A planet saved before planets reached their poles: widened, and to be regenerated. */
	upgraded: boolean;
}

/**
 * Encoding boundary.
 *
 * Everything in the app goes through this interface so the on-disk encoding can
 * change without touching the world model.
 */
export interface WorldSerializer {
	/** The world as it is now: edits made while it is encoded are not in it. */
	encode(world: World, options?: { kind?: SaveKind }): Promise<Uint8Array<ArrayBuffer>>;
	decode(bytes: Uint8Array): Promise<LoadedWorld>;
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

function decodeBase64(encoded: string): ArrayBuffer {
	const binary = atob(encoded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes.buffer;
}

function shapeOf({ width, height, extent, grid }: ScalarField): FieldShape {
	const { spec } = grid;
	const named: string = spec.kind;
	return { width, height, extent: { ...extent }, ...(named === 'lonlat' ? {} : { grid: spec }) };
}

/** A field as a file holds it, or an error naming it when its grid is unknown or does not fit. */
function fieldFrom(id: string, shape: FieldShape, values: ArrayBuffer): ScalarField {
	const { width, height, extent, grid } = shape;
	try {
		if (grid) gridOf(grid);
		return new ScalarField({ width, height, extent, grid, data: new Float32Array(values) });
	} catch (cause) {
		const on = grid ? `"${String(grid.kind)}"` : 'longitude-latitude';
		const why = cause instanceof Error ? cause.message : String(cause);
		throw new Error(`Cannot read the field "${id}" on its ${on} grid: ${why}`, { cause });
	}
}

/**
 * Version 1: one JSON document, with fields as base64. Still read, so older
 * exports open; written only by tests and scripts.
 */
export class JsonWorldSerializer {
	serialize(world: World): WorldDocument {
		const fields: Record<string, SerializedScalarField> = {};
		for (const id of world.fields.ids()) {
			const field = world.fields.require(id);
			fields[id] = { ...shapeOf(field), data: encodeFloat32(field.data) };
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
		return this.read(input).world;
	}

	read(input: unknown): Pick<LoadedWorld, 'world' | 'upgraded'> {
		const doc = input as WorldDocument;
		if (!doc || typeof doc !== 'object') throw notWorld();
		// Some other program's JSON.
		if (typeof doc.formatVersion !== 'number' || doc.formatVersion < FORMAT_VERSION) {
			throw notWorld();
		}
		if (doc.formatVersion !== FORMAT_VERSION) throw newer(doc.formatVersion, FORMAT_VERSION);
		const fields = new FieldStore();
		for (const [id, serialized] of Object.entries(doc.fields ?? {})) {
			fields.set(id, fieldFrom(id, serialized, decodeBase64(serialized.data)));
		}
		const world: World = {
			metadata: structuredClone(doc.metadata),
			graphs: GraphStore.import(doc.graphs ?? {}),
			geometries: GeometryStore.import(doc.geometries ?? {}),
			fields,
			pipeline: structuredClone(doc.pipeline),
			edits: structuredClone(doc.edits ?? [])
		};
		return { world, upgraded: migrateLoaded(world) };
	}

	stringify(world: World): string {
		return JSON.stringify(this.serialize(world), null, '\t');
	}

	parse(text: string): World {
		return this.readText(text).world;
	}

	readText(text: string): Pick<LoadedWorld, 'world' | 'upgraded'> {
		let doc: unknown;
		try {
			doc = JSON.parse(text);
		} catch (cause) {
			throw damaged(cause instanceof Error ? cause.message : String(cause), cause);
		}
		return this.read(doc);
	}
}

const GRAPHS_CHUNK = 'graphs';
const GEOMETRIES_CHUNK = 'geometries';
const FIELD_PREFIX = 'field:';

/** What the header of a binary file says, besides the table of its chunks. */
interface BinaryHeader {
	kind: SaveKind;
	metadata: WorldMetadata;
	pipeline: PipelineState;
	edits: WorldEdit[];
	/** Recipes only. */
	outputHashes?: Record<ArtifactId, string>;
	generatedBy: { app: string; exportedAt: string };
}

/**
 * Version 2: a binary file (see `container.ts`) with one chunk per field, one
 * for the graphs and one for the geometries. Every value comes back bit for
 * bit. It reads version 1 documents too.
 *
 * Fields are written as the platform holds them, which is little-endian
 * wherever browsers and Node run this.
 */
export class BinaryWorldSerializer implements WorldSerializer {
	async encode(
		world: World,
		{ kind = 'full' }: { kind?: SaveKind } = {}
	): Promise<Uint8Array<ArrayBuffer>> {
		// Everything is copied before the first await: the world can be edited
		// while its chunks are compressed.
		const header: BinaryHeader = {
			kind,
			metadata: structuredClone(world.metadata),
			pipeline: structuredClone(world.pipeline),
			edits: structuredClone(world.edits),
			...(kind === 'recipe' ? { outputHashes: validHashes(world) } : {}),
			generatedBy: { app: 'atlas-001', exportedAt: new Date().toISOString() }
		};
		return packContainer({ ...header }, kind === 'full' ? chunksOf(world) : []);
	}

	async decode(bytes: Uint8Array): Promise<LoadedWorld> {
		if (!hasMagic(bytes)) return { ...this.#decodeJson(bytes), kind: 'full' };
		const container = await openContainer(bytes);
		const header = container.header as unknown as BinaryHeader;
		const world: World = {
			metadata: header.metadata,
			graphs: new GraphStore(),
			geometries: new GeometryStore(),
			fields: new FieldStore(),
			pipeline: header.pipeline,
			edits: header.edits
		};
		await Promise.all(
			container.chunks.map(async (chunk) => {
				const data = await container.read(chunk);
				if (chunk.name.startsWith(FIELD_PREFIX)) {
					// A field that does not fit its grid is not damaged: it says so itself.
					const id = chunk.name.slice(FIELD_PREFIX.length);
					const shape = (chunk.info ?? {}) as unknown as FieldShape;
					world.fields.set(id, fieldFrom(id, shape, data.buffer));
				} else {
					await intact(`chunk "${chunk.name}"`, () => readChunk(world, chunk, data));
				}
			})
		);
		const upgraded = migrateLoaded(world);
		if (header.kind !== 'recipe') return { world, kind: 'full', upgraded };
		for (const artifact of Object.values(world.pipeline.artifacts)) {
			artifact.state = 'missing';
			delete artifact.error;
		}
		world.pipeline.provenance = {};
		return { world, kind: 'recipe', recordedHashes: header.outputHashes ?? {}, upgraded };
	}

	#decodeJson(bytes: Uint8Array): Pick<LoadedWorld, 'world' | 'upgraded'> {
		const first = bytes.find((b) => b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d);
		if (first !== 0x7b) throw notWorld();
		return new JsonWorldSerializer().readText(decodeText(bytes));
	}
}

function chunksOf(world: World): ChunkInput[] {
	const chunks: ChunkInput[] = world.fields.ids().map((id) => {
		const field = world.fields.require(id);
		const { data } = field;
		return {
			name: FIELD_PREFIX + id,
			filter: 'shuffle4',
			bytes: shuffle4(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)),
			info: { ...shapeOf(field) }
		};
	});
	chunks.push(
		{
			name: GRAPHS_CHUNK,
			filter: 'none',
			bytes: encodeText(stringifyExact(world.graphs.export()))
		},
		{
			name: GEOMETRIES_CHUNK,
			filter: 'none',
			bytes: encodeGeometries(world.geometries.export())
		}
	);
	return chunks;
}

/** Puts the graphs or the geometries in the world. Chunks it does not know are skipped. */
function readChunk(world: World, chunk: ChunkEntry, data: Uint8Array<ArrayBuffer>): void {
	if (chunk.name === GRAPHS_CHUNK) {
		const graphs = parseExact(decodeText(data)) as Record<GraphId, SerializedGraph>;
		world.graphs = GraphStore.import(graphs);
	} else if (chunk.name === GEOMETRIES_CHUNK) {
		world.geometries = GeometryStore.import(decodeGeometries(data));
	}
}

/**
 * The hash of every valid artifact as it stands. The ones in the provenance
 * were taken when the stages ran, before any edit applied in place since.
 */
function validHashes(world: World): Record<ArtifactId, string> {
	const hashes: Record<ArtifactId, string> = {};
	for (const { id, state } of Object.values(world.pipeline.artifacts)) {
		if (state !== 'valid') continue;
		const hash = hashArtifact(world, id);
		if (hash !== 'missing') hashes[id] = hash;
	}
	return hashes;
}

/**
 * The stages whose output differs from what a recipe recorded, in the order
 * they run: the generator has changed since the recipe was saved.
 */
export function compareWithRecorded(world: World, recorded: Record<ArtifactId, string>): StepId[] {
	return orderedSteps()
		.filter((step) =>
			step.outputs.some((id) => id in recorded && hashArtifact(world, id) !== recorded[id])
		)
		.map((step) => step.id);
}

export const worldSerializer: WorldSerializer = new BinaryWorldSerializer();
