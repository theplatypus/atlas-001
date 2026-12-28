import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { GRAPH_BIOME_MAP } from '../../src/lib/world/model/types.js';
import { applyPatch } from '../../src/lib/world/pipeline/applyPatch.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { seaIceToGeoJSON } from '../../src/lib/rendering/geojson.js';
import Graph from 'graphology';

/** The edge drawn round sea ice stored as these polygons. */
function edgeOf(coordinates: Position[][][]): Position[][] {
	const world = createWorld({ seed: 'ice' });
	const graph = new Graph({ type: 'undirected' });
	graph.addNode('bm_seaIce', { biome: 'seaIce', kind: 'ice', geometryId: 'biomemap/seaIce' });
	applyPatch(world, {
		graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_BIOME_MAP, graph: graph.export() }],
		geometryChanges: [
			{
				kind: 'setGeometry',
				geometryId: 'biomemap/seaIce',
				geometry: { type: 'MultiPolygon', coordinates }
			}
		]
	});
	const [area, edge, ...others] = seaIceToGeoJSON(world).features;
	expect(others).toEqual([]);
	expect(area!.properties.part).toBe('area');
	expect(area!.geometry).toEqual({ type: 'MultiPolygon', coordinates });
	expect(edge!.properties.part).toBe('edge');
	return edge!.geometry.coordinates as Position[][];
}

describe('the edge of the sea ice', () => {
	it('is the outline of an area and of its holes', () => {
		const outer: Position[] = [
			[0, 60],
			[20, 60],
			[20, 70],
			[0, 60]
		];
		const hole: Position[] = [
			[12, 62],
			[14, 62],
			[14, 63],
			[12, 62]
		];
		expect(edgeOf([[outer, hole]])).toEqual([outer, hole]);
	});

	it('leaves out the way an area over a pole is cut open along', () => {
		// Round the ice from west to east, up the way to the pole, and back down it.
		const south: Position[] = [
			[-170, 71],
			[-60, 74],
			[50, 72],
			[190, 71]
		];
		const ring: Position[] = [...south, [185, 80], [185, 90], [-175, 90], [-175, 80], [-170, 71]];
		expect(edgeOf([[ring]])).toEqual([south]);
	});
});
