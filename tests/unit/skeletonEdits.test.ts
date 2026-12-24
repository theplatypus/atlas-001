import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit, setStepParameter } from '../../src/lib/world/model/world.js';
import {
	artifactState,
	invalidateArtifact,
	invalidateDownstream,
	runStale
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_INTRAPLATE,
	ARTIFACT_PLATES,
	ARTIFACT_SKELETON,
	ARTIFACT_TECTONICS,
	FIELD_SKELETON_BASE,
	FIELD_SKELETON_TARGET,
	GRAPH_PLATES,
	GRAPH_RIVERS,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { WorldEditDraft } from '../../src/lib/world/model/edits.js';
import type { SkeletonAnchorId, ValleyId } from '../../src/lib/world/model/ids.js';
import { applyEditToWorld } from '../../src/lib/world/model/applyEdit.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import {
	prepareSkeleton,
	skeletonElevation,
	valleyPlace
} from '../../src/lib/world/skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import { KM_PER_DEGREE } from '../../src/lib/world/fields/lonLatGrid.js';
import { offsetKm } from '../../src/lib/world/skeleton/graph.js';
import { DEFAULT_SKELETON_PARAMS } from '../../src/lib/world/skeleton/types.js';

async function generate(seed: string, skeleton: Record<string, unknown> = {}): Promise<World> {
	const world = createWorld({ seed });
	for (const [key, value] of Object.entries(skeleton)) {
		setStepParameter(world, 'skeleton', key, value);
	}
	await runStale(world);
	return world;
}

/** Records a skeleton edit as the editor does: in place, what follows stale. */
function editSkeleton(world: World, edit: WorldEditDraft): void {
	recordEdit(world, edit);
	invalidateDownstream(world, ARTIFACT_SKELETON);
}

function valleys(world: World): Graph {
	return world.graphs.require(GRAPH_SKELETON_VALLEYS);
}

function positionOf(graph: Graph, id: string): Position {
	return [graph.getNodeAttribute(id, 'x') as number, graph.getNodeAttribute(id, 'y') as number];
}

function distanceKm([ax, ay]: Position, [bx, by]: Position): number {
	return Math.hypot(...offsetKm(ax, ay, bx, by));
}

/** Each valley's anchors, mouth excluded, and the anchor it flows into. */
function valleyMembers(graph: Graph): Map<string, { anchors: string[]; mouth: string }> {
	const members = new Map<string, { anchors: string[]; mouth: string }>();
	const sources = new Set<string>();
	graph.forEachEdge((_edge, attributes, source) => {
		const id = attributes.valleyId as string;
		if (!members.has(id)) members.set(id, { anchors: [], mouth: '' });
		members.get(id)!.anchors.push(source);
		sources.add(source);
	});
	graph.forEachEdge((_edge, attributes, _source, target) => {
		const member = members.get(attributes.valleyId as string)!;
		if (!member.anchors.includes(target)) member.mouth = target;
	});
	return members;
}

/** Every anchor upstream of `from`, those included. */
function upstreamOf(graph: Graph, from: string[]): Set<string> {
	const found = new Set(from);
	const stack = [...from];
	while (stack.length > 0) {
		graph.forEachInNeighbor(stack.pop()!, (above) => {
			if (!found.has(above)) {
				found.add(above);
				stack.push(above);
			}
		});
	}
	return found;
}

function prepared(world: World, withValleys = true): PreparedSkeleton {
	const stored = valleys(world);
	const graph = withValleys ? stored : new Graph({ type: 'directed' });
	if (!withValleys) graph.setAttribute('spacingKm', stored.getAttribute('spacingKm'));
	return prepareSkeleton(skeletonCurves(graph, world.graphs.require(GRAPH_SKELETON_RIDGES)), {
		extent: world.metadata.extent,
		seed: world.metadata.seed,
		variation: DEFAULT_SKELETON_PARAMS.variation
	});
}

/** The skeleton's elevation at a place, from the world's own targets. */
function elevation(world: World, skeleton: PreparedSkeleton, [x, y]: Position): number {
	const target = world.fields.require(FIELD_SKELETON_TARGET).sample(x, y);
	const base = world.fields.require(FIELD_SKELETON_BASE).sample(x, y);
	return skeletonElevation(skeleton, x, y, target, base);
}

/** A place `km` from `at` along the unit direction (east, north) in km. */
function along([x, y]: Position, [east, north]: [number, number], km: number): Position {
	const kx = KM_PER_DEGREE * Math.cos((y * Math.PI) / 180);
	return [x + (east * km) / kx, y + (north * km) / KM_PER_DEGREE];
}

/** Where the lowest ground lies on a cross-section, km along it: the middle of the floor. */
function lowestAt(values: number[], offsets: number[]): number {
	const lowest = Math.min(...values);
	const floor = offsets.filter((_o, k) => values[k]! <= lowest + 2);
	return floor.reduce((sum, o) => sum + o, 0) / floor.length;
}

describe('relief skeleton edits', () => {
	it('keep the skeleton valid and dirty only what follows it', async () => {
		const world = await generate('skeleton-edit-dirty');
		const graph = valleys(world);
		const anchor = graph.nodes().find((id) => !graph.getNodeAttribute(id, 'outlet'))!;
		const [x, y] = positionOf(graph, anchor);
		editSkeleton(world, {
			kind: 'moveSkeletonAnchor',
			target: ARTIFACT_SKELETON,
			anchorId: anchor as SkeletonAnchorId,
			x: x + 0.05,
			y
		});
		expect(artifactState(world, ARTIFACT_SKELETON)).toBe('valid');
		expect(artifactState(world, ARTIFACT_INTRAPLATE)).toBe('valid');
		expect(artifactState(world, ARTIFACT_TECTONICS)).toBe('valid');
		for (const after of ['height', 'flowDirection', 'rivers', 'biomeMap']) {
			expect(artifactState(world, after), after).toBe('dirty');
		}
	}, 60_000);

	it('replay after the skeleton regenerates, each logged once', async () => {
		const world = await generate('skeleton-edit-replay');
		const graph = valleys(world);
		const ridges = world.graphs.require(GRAPH_SKELETON_RIDGES);
		const members = valleyMembers(graph);
		// A tributary to remove, and an anchor of another valley well clear of it.
		const removed = [...members.keys()]
			.sort()
			.find((id) => !graph.getNodeAttribute(members.get(id)!.mouth, 'outlet'))!;
		const gone = upstreamOf(graph, members.get(removed)!.anchors);
		const valleyAnchor = graph
			.nodes()
			.sort()
			.find((id) => !gone.has(id) && !graph.getNodeAttribute(id, 'outlet'))!;
		const ridgeAnchor = ridges.nodes().sort()[0]!;
		const [vx, vy] = positionOf(graph, valleyAnchor);
		const [rx, ry] = positionOf(ridges, ridgeAnchor);
		const valleyZ = graph.getNodeAttribute(valleyAnchor, 'z');
		const ridgeZ = ridges.getNodeAttribute(ridgeAnchor, 'z');
		editSkeleton(world, {
			kind: 'moveSkeletonAnchor',
			target: ARTIFACT_SKELETON,
			anchorId: valleyAnchor as SkeletonAnchorId,
			x: vx + 0.04,
			y: vy - 0.03
		});
		editSkeleton(world, {
			kind: 'moveSkeletonAnchor',
			target: ARTIFACT_SKELETON,
			anchorId: ridgeAnchor as SkeletonAnchorId,
			x: rx - 0.05,
			y: ry + 0.02
		});
		editSkeleton(world, {
			kind: 'removeValley',
			target: ARTIFACT_SKELETON,
			valleyId: removed as ValleyId
		});

		invalidateArtifact(world, ARTIFACT_SKELETON);
		await runStale(world);
		const after = valleys(world);
		const afterRidges = world.graphs.require(GRAPH_SKELETON_RIDGES);
		expect(positionOf(after, valleyAnchor)).toEqual([vx + 0.04, vy - 0.03]);
		expect(after.getNodeAttribute(valleyAnchor, 'z')).toBe(valleyZ);
		expect(positionOf(afterRidges, ridgeAnchor)).toEqual([rx - 0.05, ry + 0.02]);
		expect(afterRidges.getNodeAttribute(ridgeAnchor, 'z')).toBe(ridgeZ);
		for (const id of gone) expect(after.hasNode(id)).toBe(false);
		after.forEachEdge((_edge, attributes) => expect(attributes.valleyId).not.toBe(removed));
		const kinds = world.edits.map((e) => e.kind);
		expect(kinds.filter((k) => k === 'moveSkeletonAnchor')).toHaveLength(2);
		expect(kinds.filter((k) => k === 'removeValley')).toHaveLength(1);
	}, 60_000);

	it('give the same world, every identity kept, when made again from the same seed and edits', async () => {
		const make = async () => {
			const world = await generate('skeleton-edit-identities');
			const graph = valleys(world);
			const members = valleyMembers(graph);
			const removed = [...members.keys()]
				.sort()
				.find((id) => !graph.getNodeAttribute(members.get(id)!.mouth, 'outlet'))!;
			const gone = upstreamOf(graph, members.get(removed)!.anchors);
			const anchor = graph
				.nodes()
				.sort()
				.find((id) => !gone.has(id) && !graph.getNodeAttribute(id, 'outlet'))!;
			const [x, y] = positionOf(graph, anchor);
			editSkeleton(world, {
				kind: 'moveSkeletonAnchor',
				target: ARTIFACT_SKELETON,
				anchorId: anchor as SkeletonAnchorId,
				x: x + 0.04,
				y: y - 0.03
			});
			editSkeleton(world, {
				kind: 'removeValley',
				target: ARTIFACT_SKELETON,
				valleyId: removed as ValleyId
			});
			await runStale(world);
			return world;
		};
		const a = await make();
		const b = await make();
		const ids = a.graphs.ids().sort();
		expect(b.graphs.ids().sort()).toEqual(ids);
		expect(ids).toEqual(expect.arrayContaining([GRAPH_SKELETON_VALLEYS, GRAPH_SKELETON_RIDGES]));
		// Regions, plates, hotspots, skeleton anchors, river nodes, lakes: every
		// graph has the same nodes and edges, under the same identifiers.
		for (const id of ids) {
			const ga = a.graphs.require(id);
			const gb = b.graphs.require(id);
			expect(gb.nodes().sort(), id).toEqual(ga.nodes().sort());
			expect(gb.edges().sort(), id).toEqual(ga.edges().sort());
		}
		// The skeleton's anchors stand at the same places and heights, in the
		// same valleys and ridges.
		for (const id of [GRAPH_SKELETON_VALLEYS, GRAPH_SKELETON_RIDGES]) {
			const ga = a.graphs.require(id);
			const gb = b.graphs.require(id);
			expect(ga.order).toBeGreaterThan(100);
			ga.forEachNode((node, attributes) => {
				const other = gb.getNodeAttributes(node);
				expect([other.x, other.y, other.z], node).toEqual([
					attributes.x,
					attributes.y,
					attributes.z
				]);
			});
			ga.forEachEdge((edge, attributes) => {
				const other = gb.getEdgeAttributes(edge);
				expect(other.valleyId ?? other.ridgeId, edge).toBe(
					attributes.valleyId ?? attributes.ridgeId
				);
			});
		}
	}, 120_000);

	it('move the mouth of every tributary with the confluence they join at', async () => {
		const world = await generate('skeleton-edit-confluence');
		const graph = valleys(world);
		const confluence = graph
			.nodes()
			.sort()
			.find((id) => graph.inDegree(id) >= 3 && !graph.getNodeAttribute(id, 'outlet'))!;
		const [x, y] = positionOf(graph, confluence);
		const others = graph.outNeighbors(confluence).concat(graph.inNeighbors(confluence));
		const kept = others.map((id) => positionOf(graph, id));
		editSkeleton(world, {
			kind: 'moveSkeletonAnchor',
			target: ARTIFACT_SKELETON,
			anchorId: confluence as SkeletonAnchorId,
			x: x + 0.03,
			y: y + 0.03
		});
		expect(others.map((id) => positionOf(graph, id))).toEqual(kept);
		const curves = skeletonCurves(graph).valleys;
		const joining = new Set<string>();
		graph.forEachInEdge(confluence, (_edge, attributes) => {
			joining.add(attributes.valleyId as string);
		});
		let mouths = 0;
		curves.ids!.forEach((id, c) => {
			if (!joining.has(id)) return;
			// Each curve runs from its mouth to its head; the parent's passes through.
			const from = curves.offsets[c]!;
			const to = curves.offsets[c + 1]!;
			const at: Position[] = [];
			for (let k = from; k < to; k++) at.push([curves.x[k]!, curves.y[k]!]);
			const hit = at.findIndex(([px, py]) => px === x + 0.03 && py === y + 0.03);
			expect(hit, id).toBeGreaterThanOrEqual(0);
			if (hit === 0) mouths++;
		});
		expect(mouths).toBeGreaterThanOrEqual(2);
	}, 60_000);

	it('leave a trunk’s outlet where it is', async () => {
		const world = await generate('skeleton-edit-outlet');
		const graph = valleys(world);
		const outlet = graph.nodes().find((id) => graph.getNodeAttribute(id, 'outlet') === true)!;
		const before = positionOf(graph, outlet);
		const base = { id: 'ed_9999' as const, createdAt: '', target: ARTIFACT_SKELETON };
		expect(
			applyEditToWorld(world, {
				...base,
				kind: 'moveSkeletonAnchor',
				anchorId: outlet as SkeletonAnchorId,
				x: before[0] + 0.1,
				y: before[1]
			})
		).toBe(false);
		expect(positionOf(graph, outlet)).toEqual(before);
	}, 60_000);

	it('put an anchor dropped outside the world just inside it', async () => {
		const world = await generate('skeleton-edit-outside');
		const graph = valleys(world);
		const anchor = graph.nodes().find((id) => !graph.getNodeAttribute(id, 'outlet'))!;
		editSkeleton(world, {
			kind: 'moveSkeletonAnchor',
			target: ARTIFACT_SKELETON,
			anchorId: anchor as SkeletonAnchorId,
			x: 500,
			y: -500
		});
		const [x, y] = positionOf(graph, anchor);
		const { extent } = world.metadata;
		expect(x).toBeLessThan(extent.maxX);
		expect(x).toBeGreaterThan(extent.maxX - 1);
		expect(y).toBeGreaterThan(extent.minY);
		expect(y).toBeLessThan(extent.minY + 1);
	}, 60_000);

	it('change nothing for an anchor or a valley that is not there', async () => {
		const world = await generate('skeleton-edit-missing');
		const before = valleys(world).export();
		const ridgesBefore = world.graphs.require(GRAPH_SKELETON_RIDGES).export();
		const base = { id: 'ed_9999' as const, createdAt: '', target: ARTIFACT_SKELETON };
		for (const anchorId of ['sk_v9_99999_99999', 'sk_r9_1_1_9_2_2', 'cp_g0001'] as const) {
			expect(
				applyEditToWorld(world, {
					...base,
					kind: 'moveSkeletonAnchor',
					anchorId: anchorId as SkeletonAnchorId,
					x: 1,
					y: 20
				})
			).toBe(false);
		}
		expect(
			applyEditToWorld(world, { ...base, kind: 'removeValley', valleyId: 'vl_v9_99999_99999' })
		).toBe(false);
		expect(valleys(world).export()).toEqual(before);
		expect(world.graphs.require(GRAPH_SKELETON_RIDGES).export()).toEqual(ridgesBefore);
	}, 60_000);

	it('remove a valley with everything upstream, keeping its parent’s anchor and the ridges', async () => {
		const world = await generate('skeleton-edit-remove');
		const graph = valleys(world);
		const members = valleyMembers(graph);
		// A valley that has tributaries of its own and joins another.
		const [id, valley] = [...members.entries()]
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.find(
				([, v]) =>
					!graph.getNodeAttribute(v.mouth, 'outlet') &&
					upstreamOf(graph, v.anchors).size > v.anchors.length
			)!;
		const gone = upstreamOf(graph, valley.anchors);
		const ridges = world.graphs.require(GRAPH_SKELETON_RIDGES).export();
		const mouth = positionOf(graph, valley.mouth);
		editSkeleton(world, {
			kind: 'removeValley',
			target: ARTIFACT_SKELETON,
			valleyId: id as ValleyId
		});
		expect(graph.order).toBeGreaterThan(0);
		for (const anchor of gone) expect(graph.hasNode(anchor)).toBe(false);
		expect(positionOf(graph, valley.mouth)).toEqual(mouth);
		expect(graph.outDegree(valley.mouth)).toBe(1);
		expect(world.graphs.require(GRAPH_SKELETON_RIDGES).export()).toEqual(ridges);
	}, 60_000);
});

describe('edited relief skeletons', () => {
	it('carve the valley where its anchor was moved, and run the river down it', async () => {
		const world = await generate('skeleton-edit-move');
		const graph = valleys(world);
		const before = prepared(world);
		const rivers = world.graphs.require(GRAPH_RIVERS);
		// Each valley's river, as points.
		const carrying = new Map<string, Position[]>();
		rivers.forEachEdge((_edge, attributes) => {
			if (!attributes.valley) return;
			const points = carrying.get(attributes.valley as string) ?? [];
			const geometry = world.geometries.get(attributes.geometryId as string) as {
				coordinates: Position[];
			};
			points.push(...geometry.coordinates);
			carrying.set(attributes.valley as string, points);
		});
		const offsets = Array.from({ length: 89 }, (_v, k) => -6 + k * 0.25);
		// An anchor along a valley that carries a river past it, not a confluence,
		// whose floor lies at the anchor and whose ground 10 km across stands well
		// above it.
		let chosen: { anchor: string; valley: string; across: [number, number] } | undefined;
		for (const anchor of graph.nodes().sort()) {
			if (graph.inDegree(anchor) !== 1 || graph.outDegree(anchor) !== 1) continue;
			const valley = graph.getEdgeAttribute(graph.outEdges(anchor)[0]!, 'valleyId') as string;
			const river = carrying.get(valley);
			if (!river) continue;
			const at0 = positionOf(graph, anchor);
			if (Math.min(...river.map((q) => distanceKm(at0, q))) > 1.5) continue;
			const above = graph.inNeighbors(anchor)[0]!;
			const below = graph.outNeighbors(anchor)[0]!;
			const [ux, uy] = positionOf(graph, above);
			const [dx, dy] = positionOf(graph, below);
			const [east, north] = offsetKm(ux, uy, dx, dy);
			const length = Math.hypot(east, north);
			const across: [number, number] = [-north / length, east / length];
			const at = positionOf(graph, anchor);
			const profile = offsets.map((o) => elevation(world, before, along(at, across, o)));
			if (Math.abs(lowestAt(profile, offsets)) > 1) continue;
			if (profile[offsets.indexOf(10)]! < Math.min(...profile) + 150) continue;
			chosen = { anchor, valley, across };
			break;
		}
		expect(chosen).toBeDefined();
		const { anchor, valley, across } = chosen!;
		const old = positionOf(graph, anchor);
		const [nx, ny] = along(old, across, 10);
		editSkeleton(world, {
			kind: 'moveSkeletonAnchor',
			target: ARTIFACT_SKELETON,
			anchorId: anchor as SkeletonAnchorId,
			x: nx,
			y: ny
		});
		await runStale(world);

		const after = prepared(world);
		const profile = offsets.map((o) => elevation(world, after, along(old, across, o)));
		expect(Math.abs(lowestAt(profile, offsets) - 10)).toBeLessThan(1.5);
		// The river down that valley passes the moved anchor, on the valley's floor.
		const line: Position[] = [];
		world.graphs.require(GRAPH_RIVERS).forEachEdge((_edge, attributes) => {
			if (attributes.valley !== valley) return;
			const geometry = world.geometries.get(attributes.geometryId as string) as {
				coordinates: Position[];
			};
			line.push(...geometry.coordinates);
		});
		expect(line.length).toBeGreaterThan(0);
		const nearest = (p: Position): number => Math.min(...line.map((q) => distanceKm(p, q)));
		expect(nearest([nx, ny])).toBeLessThan(1.5);
		const c = skeletonCurves(valleys(world)).valleys.ids!.indexOf(valley);
		const near = line.filter((p) => distanceKm(p, [nx, ny]) < 15);
		expect(near.length).toBeGreaterThan(5);
		for (const [x, y] of near) {
			const place = valleyPlace(after, c, x, y);
			expect(place.distance).toBeLessThanOrEqual(place.floor);
		}
	}, 120_000);

	it('leave high ground where a removed valley ran', async () => {
		// Ice by latitude: the climate's carves troughs broad enough to reach
		// over the valleys beside them, whose ground then stays low.
		const world = await generate('skeleton-edit-high', { snowline: 'latitude', rainErosion: 0 });
		const graph = valleys(world);
		const members = valleyMembers(graph);
		const before = prepared(world);
		// A valley with tributaries, carved well below the high ground along it.
		const [id, valley] = [...members.entries()]
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.find(
				([, v]) =>
					!graph.getNodeAttribute(v.mouth, 'outlet') &&
					v.anchors.length >= 4 &&
					upstreamOf(graph, v.anchors).size > v.anchors.length
			)!;
		const gone = [...upstreamOf(graph, valley.anchors)];
		const mouth = positionOf(graph, valley.mouth);
		const places = gone.map((a) => positionOf(graph, a));
		editSkeleton(world, {
			kind: 'removeValley',
			target: ARTIFACT_SKELETON,
			valleyId: id as ValleyId
		});
		await runStale(world);
		for (const anchor of gone) expect(valleys(world).hasNode(anchor)).toBe(false);

		const after = prepared(world);
		const high = prepared(world, false);
		// Away from the parent, whose walls still reach up the old valley's mouth.
		const clear = places.filter((p) => distanceKm(p, mouth) > 12);
		expect(clear.length).toBeGreaterThan(3);
		// Each place was cut well below the high ground, and rises back to it:
		// all the way, or nearly where a neighbouring valley's walls reach.
		let level = 0;
		for (const p of clear) {
			const top = elevation(world, high, p);
			const cut = elevation(world, before, p);
			const now = elevation(world, after, p);
			expect(cut).toBeLessThan(top - 200);
			expect((now - cut) / (top - cut)).toBeGreaterThan(0.85);
			if (now >= top - 1) level++;
		}
		expect(level / clear.length).toBeGreaterThanOrEqual(0.5);
	}, 120_000);

	it('keep the rivers down their valleys to where they join, after a valley is removed', async () => {
		// A river once left its valley after a removal changed the network
		// below: the main river's junction moved to a side valley joining the
		// trunk far upstream of its own. Any side valley whose river joins a
		// trunk's may do it, so a few are removed in turn.
		const junctionsDownstream = (world: World) => {
			const curves = skeletonCurves(valleys(world), world.graphs.require(GRAPH_SKELETON_RIDGES));
			const skeleton = prepared(world);
			const index = new Map(curves.valleys.ids!.map((id, c) => [id, c]));
			const rivers = world.graphs.require(GRAPH_RIVERS);
			const wrong: string[] = [];
			let checked = 0;
			rivers.forEachEdge((edge, attributes, _source, target) => {
				const own = index.get(attributes.valley as string);
				const out = rivers.outEdges(target)[0];
				if (own === undefined || !out) return;
				const c = index.get(rivers.getEdgeAttribute(out, 'valley') as string);
				if (c === undefined || c === own) return;
				const v = curves.valleys;
				const mouth = valleyPlace(skeleton, c, v.x[v.offsets[own]!]!, v.y[v.offsets[own]!]!);
				const node = valleyPlace(
					skeleton,
					c,
					rivers.getNodeAttribute(target, 'x') as number,
					rivers.getNodeAttribute(target, 'y') as number
				);
				// Its valley joins the one its river goes on down, where the
				// river meets it: the junction is there or below, never far above.
				// The two channels come together at a slant on a floor they share,
				// so their lines may touch up to about its width above the mouth.
				if (mouth.distance > mouth.floor || node.distance > node.floor) return;
				checked++;
				if (node.along > mouth.along + 2 * node.floor)
					wrong.push(`${edge}: ${node.along} above ${mouth.along}`);
			});
			return { checked, wrong };
		};
		const base = await generate('atlas-01');
		const before = junctionsDownstream(base);
		expect(before.checked).toBeGreaterThan(5);
		expect(before.wrong).toEqual([]);
		// Side valleys whose river joins another valley's, and that valley.
		const sides = new Map<string, string>();
		const network = base.graphs.require(GRAPH_RIVERS);
		network.forEachEdge((_edge, attributes, _source, target) => {
			const out = network.outEdges(target)[0];
			if (!attributes.valley || !out) return;
			const trunk = network.getEdgeAttribute(out, 'valley') as string | undefined;
			if (trunk && trunk !== attributes.valley) sides.set(attributes.valley as string, trunk);
		});
		const chosen = [...sides].sort(([a], [b]) => (a < b ? -1 : 1)).filter((_s, k) => k % 3 === 0);
		expect(chosen.length).toBeGreaterThanOrEqual(3);
		for (const [removed, trunk] of chosen.slice(0, 3)) {
			const world = await generate('atlas-01');
			editSkeleton(world, {
				kind: 'removeValley',
				target: ARTIFACT_SKELETON,
				valleyId: removed as ValleyId
			});
			await runStale(world);
			const after = junctionsDownstream(world);
			expect(after.checked, removed).toBeGreaterThan(5);
			expect(after.wrong, removed).toEqual([]);
			// The trunk's rivers stay down its channel.
			const rivers = world.graphs.require(GRAPH_RIVERS);
			const skeleton = prepared(world);
			const curves = skeletonCurves(valleys(world), world.graphs.require(GRAPH_SKELETON_RIDGES));
			const c = curves.valleys.ids!.indexOf(trunk);
			expect(c, trunk).toBeGreaterThanOrEqual(0);
			let points = 0;
			let off = 0;
			rivers.forEachEdge((_edge, attributes) => {
				if (attributes.valley !== trunk) return;
				const line = (
					world.geometries.get(attributes.geometryId as string) as { coordinates: Position[] }
				).coordinates;
				for (const [x, y] of line) {
					const place = valleyPlace(skeleton, c, x, y);
					points++;
					if (place.distance > Math.max(place.floor, 5)) off++;
				}
			});
			expect(points, trunk).toBeGreaterThan(0);
			expect(off / points, `${trunk} after removing ${removed}`).toBeLessThan(0.1);
		}
	}, 120_000);

	it('do nothing where a regenerated skeleton no longer has their anchors', async () => {
		const world = await generate('skeleton-edit-changed');
		const graph = valleys(world);
		const ridges = world.graphs.require(GRAPH_SKELETON_RIDGES);
		const movable = graph
			.nodes()
			.sort()
			.filter((id) => !graph.getNodeAttribute(id, 'outlet'));
		const moved = movable.filter((_id, k) => k % 50 === 0);
		for (const anchorId of moved) {
			const [x, y] = positionOf(graph, anchorId);
			editSkeleton(world, {
				kind: 'moveSkeletonAnchor',
				target: ARTIFACT_SKELETON,
				anchorId: anchorId as SkeletonAnchorId,
				x: x + 0.01,
				y
			});
		}
		const ridge = ridges.nodes().sort()[0]!;
		editSkeleton(world, {
			kind: 'moveSkeletonAnchor',
			target: ARTIFACT_SKELETON,
			anchorId: ridge as SkeletonAnchorId,
			x: 0,
			y: 30
		});
		const removed = [...valleyMembers(graph).keys()].sort()[0]!;
		editSkeleton(world, {
			kind: 'removeValley',
			target: ARTIFACT_SKELETON,
			valleyId: removed as ValleyId
		});
		const nodesBefore = new Set(movable);

		// Every plate turned round: the uplift, and so the skeleton, change.
		const plates = world.graphs.require(GRAPH_PLATES);
		for (const plateId of plates.nodes().sort()) {
			recordEdit(world, {
				kind: 'setPlateMotion',
				target: ARTIFACT_PLATES,
				plateId,
				speed: 6,
				heading: (plates.nodes().indexOf(plateId) * 97) % 360
			});
		}
		invalidateDownstream(world, ARTIFACT_PLATES);
		await runStale(world);
		expect(artifactState(world, ARTIFACT_SKELETON)).toBe('valid');
		expect(artifactState(world, 'rivers')).toBe('valid');

		const regenerated = valleys(world);
		const kept = moved.filter((id) => regenerated.hasNode(id));
		const lost = moved.filter((id) => !regenerated.hasNode(id));
		expect(lost.length).toBeGreaterThan(0);
		expect(regenerated.nodes().some((id) => !nodesBefore.has(id))).toBe(true);
		// The edits whose anchors are still there apply, the others do nothing.
		for (const id of kept) {
			const edit = world.edits.find((e) => e.kind === 'moveSkeletonAnchor' && e.anchorId === id)!;
			if (edit.kind !== 'moveSkeletonAnchor') throw new Error('not a move');
			expect(positionOf(regenerated, id)[0]).toBeCloseTo(edit.x, 12);
		}
		for (const id of lost) expect(regenerated.hasNode(id)).toBe(false);
	}, 120_000);
});
