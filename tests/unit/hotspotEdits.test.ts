import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit, setStepParameter } from '../../src/lib/world/model/world.js';
import {
	artifactState,
	invalidateArtifact,
	invalidateDownstream,
	orderedSteps,
	runStep,
	runStepAndDownstream
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_HOTSPOTS,
	ARTIFACT_INTRAPLATE,
	ARTIFACT_PLATES,
	ARTIFACT_TECTONICS,
	FIELD_HOTSPOT_RELIEF,
	GRAPH_HOTSPOTS,
	GRAPH_HOTSPOT_TRACKS,
	GRAPH_REGIONS,
	arcDistance
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { WorldEditDraft } from '../../src/lib/world/model/edits.js';
import { applyEditToWorld } from '../../src/lib/world/model/applyEdit.js';
import { nextManualHotspotId } from '../../src/lib/world/model/ids.js';
import type { HotspotAttributes } from '../../src/lib/world/generation/steps/hotspots.js';
import type { HotspotTrackAttributes } from '../../src/lib/world/generation/steps/intraplate.js';
import { SWELL_RADIUS } from '../../src/lib/world/generation/steps/intraplate.js';
import type { MultiLineStringGeometry, Position } from '../../src/lib/world/geometry/geometry.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';

/** Runs every stale stage up to and including the intra-plate stage. */
async function runUpToIntraplate(world: World): Promise<void> {
	for (const step of orderedSteps()) {
		const states = step.outputs.map((o) => artifactState(world, o));
		if (states.some((s) => s !== 'valid')) await runStep(world, step.id);
		if (step.id === 'intraplate') return;
	}
}

async function generate(seed: string, count: number): Promise<World> {
	const world = createWorld({ seed });
	setStepParameter(world, 'hotspots', 'count', count);
	await runUpToIntraplate(world);
	return world;
}

/** Records a hotspot edit as the editor does: in place, what follows stale. */
function editHotspot(world: World, edit: WorldEditDraft): void {
	recordEdit(world, edit);
	invalidateDownstream(world, ARTIFACT_HOTSPOTS);
}

function hotspot(world: World, id: string): HotspotAttributes | undefined {
	const graph = world.graphs.get(GRAPH_HOTSPOTS)!;
	return graph.hasNode(id)
		? (graph.getNodeAttributes(id) as unknown as HotspotAttributes)
		: undefined;
}

function trackOf(world: World, id: string): HotspotTrackAttributes | undefined {
	const graph = world.graphs.get(GRAPH_HOTSPOT_TRACKS)!;
	return graph.hasNode(id)
		? (graph.getNodeAttributes(id) as unknown as HotspotTrackAttributes)
		: undefined;
}

function reliefAt(world: World, [x, y]: Position): number {
	return world.fields.require(FIELD_HOTSPOT_RELIEF).sample(x, y);
}

/**
 * How far from a hotspot or its track its relief falls below 0.05, in degrees:
 * the swell, 0.35 high, is under that from 1.5 swell radii out, and the cones
 * are far narrower.
 */
function reach(world: World): number {
	const { extent } = world.metadata;
	const regions = world.graphs.require(GRAPH_REGIONS).order;
	const spacing = Math.sqrt(((extent.maxX - extent.minX) * (extent.maxY - extent.minY)) / regions);
	return 1.5 * SWELL_RADIUS * spacing;
}

/** True where nothing but the hotspot `except` raises relief near `at`. */
function isolated(world: World, at: Position, except: string, gap: number): boolean {
	const graph = world.graphs.require(GRAPH_HOTSPOTS);
	const tracks = world.graphs.require(GRAPH_HOTSPOT_TRACKS);
	return graph.nodes().every((id) => {
		if (id === except) return true;
		const { position } = graph.getNodeAttributes(id) as unknown as HotspotAttributes;
		if (arcDistance(at[0], at[1], position[0], position[1]) < gap) return false;
		const t = tracks.hasNode(id)
			? (tracks.getNodeAttributes(id) as unknown as HotspotTrackAttributes)
			: undefined;
		const line = t?.trackGeometryId
			? (world.geometries.get(t.trackGeometryId) as MultiLineStringGeometry).coordinates.flat()
			: [];
		return line.every(([x, y]) => arcDistance(at[0], at[1], x, y) >= gap);
	});
}

describe('hotspot edits', () => {
	it('replay after the hotspots regenerate, each logged once', async () => {
		const world = await generate('hotspot-edits', 4);
		const added = nextManualHotspotId(world.metadata.counters);
		expect(added).toBe('hs_m0000');
		editHotspot(world, {
			kind: 'moveHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: 'hs_g0001',
			x: 0,
			y: 30
		});
		editHotspot(world, {
			kind: 'addHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: added,
			x: 10,
			y: 20
		});
		editHotspot(world, { kind: 'removeHotspot', target: ARTIFACT_HOTSPOTS, hotspotId: 'hs_g0002' });

		invalidateArtifact(world, ARTIFACT_HOTSPOTS);
		await runUpToIntraplate(world);
		expect(hotspot(world, 'hs_g0001')!.position).toEqual([0, 30]);
		expect(hotspot(world, added)).toMatchObject({ position: [10, 20], manual: true });
		expect(hotspot(world, 'hs_g0002')).toBeUndefined();
		expect(trackOf(world, 'hs_g0002')).toBeUndefined();
		expect(trackOf(world, added)).toBeDefined();
		const kinds = world.edits.map((e) => e.kind);
		for (const kind of ['moveHotspot', 'addHotspot', 'removeHotspot']) {
			expect(kinds.filter((k) => k === kind)).toHaveLength(1);
		}
	});

	it('changes nothing for a hotspot that is not there', async () => {
		const world = await generate('hotspot-missing', 3);
		const before = world.graphs.require(GRAPH_HOTSPOTS).export();
		const base = { id: 'ed_9999' as const, createdAt: '', target: ARTIFACT_HOTSPOTS };
		expect(
			applyEditToWorld(world, { ...base, kind: 'moveHotspot', hotspotId: 'hs_g9999', x: 1, y: 20 })
		).toBe(false);
		expect(applyEditToWorld(world, { ...base, kind: 'removeHotspot', hotspotId: 'hs_g9999' })).toBe(
			false
		);
		expect(world.graphs.require(GRAPH_HOTSPOTS).export()).toEqual(before);
	});

	it('puts a hotspot dropped outside the world just inside it', async () => {
		const world = await generate('hotspot-outside', 3);
		editHotspot(world, {
			kind: 'moveHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: 'hs_g0001',
			x: 500,
			y: -500
		});
		const [x, y] = hotspot(world, 'hs_g0001')!.position;
		const { extent } = world.metadata;
		expect(x).toBeLessThan(extent.maxX);
		expect(x).toBeGreaterThan(extent.maxX - 1);
		expect(y).toBeGreaterThan(extent.minY);
		expect(y).toBeLessThan(extent.minY + 1);
		await runUpToIntraplate(world);
		expect(artifactState(world, ARTIFACT_INTRAPLATE)).toBe('valid');
		expect(trackOf(world, 'hs_g0001')).toBeDefined();
	});

	it('keep the hotspots valid and dirty only what follows them', async () => {
		const world = createWorld({ seed: 'hotspot-dirty' });
		await runStepAndDownstream(world, orderedSteps()[0]!.id);
		editHotspot(world, {
			kind: 'moveHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: 'hs_g0001',
			x: 5,
			y: 25
		});
		expect(artifactState(world, ARTIFACT_HOTSPOTS)).toBe('valid');
		expect(artifactState(world, ARTIFACT_PLATES)).toBe('valid');
		expect(artifactState(world, ARTIFACT_TECTONICS)).toBe('valid');
		expect(artifactState(world, ARTIFACT_INTRAPLATE)).toBe('dirty');
		expect(artifactState(world, 'height')).toBe('dirty');
		expect(artifactState(world, 'biomeMap')).toBe('dirty');
	}, 60_000);
});

describe('edited hotspots', () => {
	it('moves a hotspot from the sea onto a continent, track, volcano and all', async () => {
		// A hotspot at sea with nothing else near it, and a place on land far
		// from every hotspot and track: the first seed that has both.
		let world: World | undefined;
		let seaId: string | undefined;
		let site: Position | undefined;
		let old: Position = [0, 0];
		let oldTrack: Position[] = [];
		for (let attempt = 0; attempt < 12 && !site; attempt++) {
			world = await generate(`hotspot-move-${attempt}`, 3);
			const w = world;
			const gap = reach(w);
			seaId = w.graphs
				.require(GRAPH_HOTSPOT_TRACKS)
				.nodes()
				.sort()
				.find((id) => !trackOf(w, id)!.land && isolated(w, hotspot(w, id)!.position, id, gap));
			if (!seaId) continue;
			old = hotspot(w, seaId)!.position;
			const oldGeometry = trackOf(w, seaId)!.trackGeometryId;
			oldTrack = oldGeometry
				? (w.geometries.get(oldGeometry) as MultiLineStringGeometry).coordinates.flat()
				: [old];
			const regions = w.graphs.require(GRAPH_REGIONS);
			site = regions
				.nodes()
				.map((id) => regions.getNodeAttributes(id) as unknown as RegionAttributes)
				.filter((r) => r.land === true)
				.map((r) => r.site)
				.find(
					(p) =>
						isolated(w, p, seaId!, gap) &&
						oldTrack.every(([x, y]) => arcDistance(p[0], p[1], x, y) >= gap)
				);
		}
		expect(site).toBeDefined();
		world = world!;

		editHotspot(world, {
			kind: 'moveHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: seaId!,
			x: site![0],
			y: site![1]
		});
		await runUpToIntraplate(world);
		const moved = trackOf(world, seaId!)!;
		expect(moved.land).toBe(true);
		if (moved.trackGeometryId) {
			const line = (world.geometries.get(moved.trackGeometryId) as MultiLineStringGeometry)
				.coordinates[0]!;
			expect(line[0]).toEqual(site);
		}
		expect(reliefAt(world, site!)).toBeGreaterThan(0.8);
		// Nothing is left along the old track, which no other hotspot comes near.
		expect(reliefAt(world, old)).toBeLessThan(0.05);
		for (const point of oldTrack) expect(reliefAt(world, point)).toBeLessThan(0.05);
	});

	it('adds and removes hotspots for good, across a whole regeneration', async () => {
		const world = await generate('hotspot-add-remove', 3);
		const gap = reach(world);
		const removed = hotspot(world, 'hs_g0001')!.position;
		const removedIsolated = isolated(world, removed, 'hs_g0001', gap);
		const added = nextManualHotspotId(world.metadata.counters);
		editHotspot(world, {
			kind: 'addHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: added,
			x: -12,
			y: 22
		});
		editHotspot(world, { kind: 'removeHotspot', target: ARTIFACT_HOTSPOTS, hotspotId: 'hs_g0001' });

		await runStepAndDownstream(world, orderedSteps()[0]!.id);
		expect(hotspot(world, added)).toBeDefined();
		expect(trackOf(world, added)).toBeDefined();
		expect(reliefAt(world, [-12, 22])).toBeGreaterThan(0.8);
		expect(hotspot(world, 'hs_g0001')).toBeUndefined();
		expect(trackOf(world, 'hs_g0001')).toBeUndefined();
		expect(world.geometries.get('intraplate/track/hs_g0001')).toBeUndefined();
		if (removedIsolated) expect(reliefAt(world, removed)).toBeLessThan(0.05);
	}, 60_000);

	it('keeps hand edits through a change of count', async () => {
		const world = await generate('hotspot-count', 4);
		const added = nextManualHotspotId(world.metadata.counters);
		editHotspot(world, {
			kind: 'addHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: added,
			x: 3,
			y: 33
		});
		editHotspot(world, {
			kind: 'moveHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: 'hs_g0001',
			x: -7,
			y: 41
		});
		for (const count of [7, 2]) {
			setStepParameter(world, 'hotspots', 'count', count);
			await runUpToIntraplate(world);
			expect(hotspot(world, added)!.position, `count ${count}`).toEqual([3, 33]);
			expect(hotspot(world, 'hs_g0001')!.position, `count ${count}`).toEqual([-7, 41]);
			expect(world.graphs.require(GRAPH_HOTSPOTS).order).toBe(count + 1);
		}
	});
});
