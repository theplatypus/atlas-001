import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WorldEditDraft, WorldEditKind } from '../../src/lib/world/model/edits.js';
import { nextManualControlPointId, nextManualHotspotId } from '../../src/lib/world/model/ids.js';
import type {
	ControlPointId,
	RegionId,
	SkeletonAnchorId,
	ValleyId
} from '../../src/lib/world/model/ids.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_HOTSPOTS,
	ARTIFACT_LAND_MASK,
	ARTIFACT_PLATES,
	ARTIFACT_RIVERS,
	ARTIFACT_SKELETON,
	GRAPH_CONTROL_POINTS,
	GRAPH_HOTSPOTS,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	GRAPH_RIVERS,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { makeEdit, redoEdits, rerunEdited, undoEdits } from '../../src/lib/world/model/undo.js';
import type { ToRerun, UndoableEdit } from '../../src/lib/world/model/undo.js';
import {
	WORLD_PRESETS,
	createWorld,
	defaultControlPointsFor,
	parameterEdit
} from '../../src/lib/world/model/world.js';
import { artifactState, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { allArtifactIds, getStep } from '../../src/lib/world/pipeline/registry.js';
import {
	compareWithRecorded,
	worldSerializer
} from '../../src/lib/world/serialization/serializer.js';
import { hashesOf } from './worldHashes.js';

/** A control point in the middle of the map, where an edit reaches the land. */
function middlePoint(world: World): { pointId: ControlPointId; x: number; y: number } {
	const graph = world.graphs.require(GRAPH_CONTROL_POINTS);
	const { minX, minY, maxX, maxY } = world.metadata.extent;
	const off = (id: string) =>
		Math.hypot(
			(graph.getNodeAttribute(id, 'x') as number) - (minX + maxX) / 2,
			(graph.getNodeAttribute(id, 'y') as number) - (minY + maxY) / 2
		);
	const pointId = graph.nodes().sort((a, b) => off(a) - off(b))[0]!;
	const { x, y } = graph.getNodeAttributes(pointId) as { x: number; y: number };
	return { pointId: pointId as ControlPointId, x, y };
}

const firstHotspot = (world: World) => {
	const graph = world.graphs.require(GRAPH_HOTSPOTS);
	const hotspotId = graph.nodes()[0]!;
	const [x, y] = graph.getNodeAttribute(hotspotId, 'position') as [number, number];
	return { hotspotId, x, y };
};

/** An anchor above others, which can be moved, and the valley it is on. */
function valleyAnchor(world: World) {
	const graph = world.graphs.require(GRAPH_SKELETON_VALLEYS);
	const anchorId = graph.findNode((id) => graph.inDegree(id) > 0 && graph.outDegree(id) > 0)!;
	const { x, y } = graph.getNodeAttributes(anchorId) as { x: number; y: number };
	const valleyId = graph.getEdgeAttribute(graph.outEdges(anchorId)[0]!, 'valleyId') as ValleyId;
	return { anchorId: anchorId as SkeletonAnchorId, valleyId, x, y };
}

/** One edit of every kind, made to fit the world as it is. */
const EDITS: Record<WorldEditKind, (world: World) => WorldEditDraft> = {
	moveControlPoint: (world) => {
		const { pointId, x, y } = middlePoint(world);
		const target = ARTIFACT_CONTROL_POINTS;
		return { kind: 'moveControlPoint', target, pointId, x: x + 1.5, y: y - 1 };
	},
	addControlPoint: (world) => {
		const { x, y } = middlePoint(world);
		const pointId = nextManualControlPointId(world.metadata.counters);
		const target = ARTIFACT_CONTROL_POINTS;
		return { kind: 'addControlPoint', target, pointId, x: x + 1, y: y + 1 };
	},
	removeControlPoint: (world) => {
		const { pointId } = middlePoint(world);
		return { kind: 'removeControlPoint', target: ARTIFACT_CONTROL_POINTS, pointId };
	},
	setControlPointLock: (world) => {
		const { pointId } = middlePoint(world);
		const target = ARTIFACT_CONTROL_POINTS;
		return { kind: 'setControlPointLock', target, pointId, locked: true };
	},
	overrideRegionLandState: (world) => {
		const regions = world.graphs.require(GRAPH_REGIONS);
		const { pointId } = middlePoint(world);
		const regionId = regions.findNode((_, a) => a.sourceControlPointId === pointId) as RegionId;
		const land = regions.getNodeAttribute(regionId, 'land') !== true;
		return { kind: 'overrideRegionLandState', target: ARTIFACT_LAND_MASK, regionId, land };
	},
	moveRiverNode: (world) => {
		const rivers = world.graphs.require(GRAPH_RIVERS);
		const nodeId = rivers.findNode((id) => rivers.inDegree(id) >= 2)!;
		const { x, y } = rivers.getNodeAttributes(nodeId) as { x: number; y: number };
		return { kind: 'moveRiverNode', target: ARTIFACT_RIVERS, nodeId, x: x + 0.4, y: y + 0.3 };
	},
	setPlateMotion: (world) => {
		const plateId = world.graphs.require(GRAPH_PLATES).nodes()[0]!;
		return { kind: 'setPlateMotion', target: ARTIFACT_PLATES, plateId, speed: 15, heading: 200 };
	},
	moveHotspot: (world) => {
		const { hotspotId, x, y } = firstHotspot(world);
		return { kind: 'moveHotspot', target: ARTIFACT_HOTSPOTS, hotspotId, x: x + 3, y: y + 2 };
	},
	addHotspot: (world) => {
		const hotspotId = nextManualHotspotId(world.metadata.counters);
		const { x, y } = middlePoint(world);
		return { kind: 'addHotspot', target: ARTIFACT_HOTSPOTS, hotspotId, x, y };
	},
	removeHotspot: (world) => {
		const { hotspotId } = firstHotspot(world);
		return { kind: 'removeHotspot', target: ARTIFACT_HOTSPOTS, hotspotId };
	},
	moveSkeletonAnchor: (world) => {
		const { anchorId, x, y } = valleyAnchor(world);
		const target = ARTIFACT_SKELETON;
		return { kind: 'moveSkeletonAnchor', target, anchorId, x: x + 0.3, y: y + 0.3 };
	},
	removeValley: (world) => {
		const { valleyId } = valleyAnchor(world);
		return { kind: 'removeValley', target: ARTIFACT_SKELETON, valleyId };
	},
	setStepParameter: () => parameterEdit('height', 'maxElevation', 5000)
};
const KINDS = Object.keys(EDITS) as WorldEditKind[];

const stale = (world: World) =>
	allArtifactIds().filter((id) => artifactState(world, id) !== 'valid');

/** Undoes steps, latest first, and runs only the stages edited. */
async function undo(world: World, ...steps: UndoableEdit[][]): Promise<void> {
	const rerun: ToRerun = new Map();
	for (const step of steps) undoEdits(world, step, rerun);
	await rerunEdited(world, rerun);
}

async function generate(seed: string): Promise<World> {
	const world = createWorld({ seed });
	await runStale(world);
	return world;
}

const region = generate('undo');

// They share a world, each leaving it as it was.
describe('undoing one edit', () => {
	it('is tried for every kind of edit there is', () => {
		const source = readFileSync('src/lib/world/model/edits.ts', 'utf8');
		const declared = [...source.matchAll(/^\tkind: '(\w+)';$/gm)].map((match) => match[1]!);
		expect(declared.length).toBeGreaterThan(0);
		expect([...KINDS].sort()).toEqual(declared.sort());
	});

	it.each(KINDS)(
		'comes back to the same world, and redoing to the edited one: %s',
		async (kind) => {
			const world = await region;
			const before = hashesOf(world);
			const params = structuredClone(world.pipeline.stepParams);
			const log = [...world.edits];

			const step = [makeEdit(world, EDITS[kind](world))];
			const { edit } = step[0]!;
			const staleAfterEdit = stale(world);
			await runStale(world);
			const edited = hashesOf(world);
			expect(edited).not.toEqual(before);

			await undo(world, step);
			// What was edited is up to date, and what follows is as stale as after the edit.
			if (kind !== 'setStepParameter') expect(artifactState(world, edit.target)).toBe('valid');
			expect(stale(world)).toEqual(staleAfterEdit);
			await runStale(world);
			expect(hashesOf(world)).toEqual(before);
			expect(world.edits).toEqual(log);
			expect(world.pipeline.stepParams).toEqual(params);

			redoEdits(world, step);
			expect(stale(world)).toEqual(staleAfterEdit);
			await runStale(world);
			expect(hashesOf(world)).toEqual(edited);
			expect(world.edits).toEqual([...log, edit]);

			await undo(world, step);
			await runStale(world);
			expect(hashesOf(world)).toEqual(before);
		}
	);
});

describe('undoing several edits', () => {
	it('comes back through each world to the first', async () => {
		const world = await generate('undo-all');
		const seen = [hashesOf(world)];
		const steps: UndoableEdit[][] = [];
		for (const kind of KINDS) {
			steps.push([makeEdit(world, EDITS[kind](world))]);
			await runStale(world);
			seen.push(hashesOf(world));
		}
		for (const step of steps.slice(-3).reverse()) {
			seen.pop();
			await undo(world, step);
			await runStale(world);
			expect(hashesOf(world)).toEqual(seen.at(-1));
		}
		// The others at once, as when they are asked for during a run.
		await undo(world, ...steps.slice(0, -3).reverse());
		await runStale(world);
		expect(hashesOf(world)).toEqual(seen[0]);
		expect(world.edits).toEqual([]);
	});

	it('gives an added hotspot, then moved, its identifier and place back', async () => {
		const world = await generate('undo-hotspot');
		const add = [makeEdit(world, EDITS.addHotspot(world))];
		const { hotspotId } = add[0]!.edit as { hotspotId: string } & UndoableEdit['edit'];
		const target = ARTIFACT_HOTSPOTS;
		const move = [makeEdit(world, { kind: 'moveHotspot', target, hotspotId, x: 5, y: 25 })];
		await runStale(world);
		const edited = hashesOf(world);

		await undo(world, move, add);
		await runStale(world);
		const hotspots = () => world.graphs.require(GRAPH_HOTSPOTS);
		expect(hotspots().hasNode(hotspotId)).toBe(false);
		// Its number is not given to another.
		expect(nextManualHotspotId(structuredClone(world.metadata.counters))).not.toBe(hotspotId);

		redoEdits(world, add);
		redoEdits(world, move);
		await runStale(world);
		expect(hotspots().getNodeAttribute(hotspotId, 'position')).toEqual([5, 25]);
		expect(hashesOf(world)).toEqual(edited);
	});

	it('leaves a stale artifact to its next run', async () => {
		const world = await generate('undo-stale');
		const before = hashesOf(world);
		const move = [makeEdit(world, EDITS.moveHotspot(world))];
		const fewer = [makeEdit(world, parameterEdit('controlPoints', 'count', 100))];
		const rerun: ToRerun = new Map();
		undoEdits(world, fewer, rerun);
		undoEdits(world, move, rerun);
		expect([...rerun]).toEqual([]);
		await runStale(world);
		expect(hashesOf(world)).toEqual(before);
	});

	it('undoes a lock without making anything after the points again, unless they moved too', async () => {
		const world = await generate('undo-lock');
		const lock = [makeEdit(world, EDITS.setControlPointLock(world))];
		expect(stale(world)).toEqual([]);
		await undo(world, lock);
		expect(stale(world)).toEqual([]);

		const move = [makeEdit(world, EDITS.moveControlPoint(world))];
		await runStale(world);
		const moved = hashesOf(world);
		const again = [makeEdit(world, EDITS.setControlPointLock(world))];
		await undo(world, again);
		expect(stale(world)).toEqual([]);
		expect(hashesOf(world)).toEqual(moved);

		redoEdits(world, again);
		await undo(world, again, move);
		expect(stale(world)).toContain('regions');
	});
});

describe('undoing a parameter', () => {
	const count = (world: World) => world.pipeline.stepParams.controlPoints!.count;

	it('gives a new continent its own count of control points back', () => {
		const { extent } = WORLD_PRESETS.find(({ id }) => id === 'continent')!;
		const world = createWorld({ seed: 'undo-continent', extent });
		const own = defaultControlPointsFor(extent);
		expect(own).not.toBe(getStep('controlPoints').defaultParams.count);
		const step = [makeEdit(world, parameterEdit('controlPoints', 'count', 300))];
		expect(count(world)).toBe(300);
		undoEdits(world, step, new Map());
		expect(count(world)).toBe(own);
		expect(world.edits).toEqual([]);
	});

	it('gives a loaded world what it had, and nothing where it had nothing', async () => {
		const file = readFileSync('tests/unit/fixtures/world-before-hotspots.json');
		const { world } = await worldSerializer.decode(new Uint8Array(file));
		const params = structuredClone(world.pipeline.stepParams);
		expect(count(world)).toBe(40);
		// Filled in on loading, and other than the stage's default.
		expect(params.height!.hotspotIslands).toBe(false);
		expect(getStep('height').defaultParams.hotspotIslands).toBe(true);
		// Not in the file: the stage's default is used.
		expect(params.height).not.toHaveProperty('coastalIslands');

		const step = [
			makeEdit(world, parameterEdit('controlPoints', 'count', 33)),
			makeEdit(world, parameterEdit('height', 'hotspotIslands', true)),
			makeEdit(world, parameterEdit('height', 'coastalIslands', 0.2)),
			makeEdit(world, parameterEdit('controlPoints', 'count', 44))
		];
		const log = world.edits.slice(0, -step.length);
		undoEdits(world, step, new Map());
		expect(world.pipeline.stepParams).toEqual(params);
		expect(world.edits).toEqual(log);
	});
});

it('exports a world after an undo as a recipe that comes out the same', async () => {
	const world = await generate('undo-recipe');
	const valleys = () => world.graphs.require(GRAPH_SKELETON_VALLEYS);
	const { valleyId } = valleyAnchor(world);
	const step = [makeEdit(world, EDITS.removeValley(world))];
	await runStale(world);
	await undo(world, step);
	await runStale(world);

	const file = await worldSerializer.encode(world, { kind: 'recipe' });
	const { world: opened, recordedHashes } = await worldSerializer.decode(file);
	await runStale(opened);
	expect(compareWithRecorded(opened, recordedHashes!)).toEqual([]);
	expect(hashesOf(opened)).toEqual(hashesOf(world));
	const has = opened.graphs
		.require(GRAPH_SKELETON_VALLEYS)
		.someEdge((_, attributes) => attributes.valleyId === valleyId);
	expect(has).toBe(true);
	expect(valleys().size).toBe(opened.graphs.require(GRAPH_SKELETON_VALLEYS).size);
});
