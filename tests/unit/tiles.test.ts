import { rasterSpec } from '../../src/lib/world/fields/grid.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { FIELD_HEIGHT, FIELD_LAND_MASK } from '../../src/lib/world/model/types.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { LAKE_COLORS } from '../../src/lib/rendering/geojson.js';
import { aspectOf, splitByAspect } from '../../src/lib/rendering/aspect.js';
import { contourPaint } from '../../src/lib/rendering/contourPaint.js';
import { viewLightDirections } from '../../src/lib/rendering/viewLight.js';
import {
	contourFeatures,
	DEFAULT_CONTOURS,
	stretchFeatures,
	traceContourLines
} from '../../src/lib/rendering/contours.js';
import type { World } from '../../src/lib/world/model/types.js';
import {
	createWorldDetail,
	sampleBicubic,
	snapshotForDetail,
	storedLakes
} from '../../src/lib/world/detail/index.js';
import type { WorldDetail } from '../../src/lib/world/detail/index.js';
import { buildVectorTile, VECTOR_TILE_SAMPLES } from '../../src/lib/rendering/tiles/vectorTile.js';
import {
	buildReliefPixels,
	renderRelief,
	RELIEF_TILE_SIZE
} from '../../src/lib/rendering/tiles/reliefTile.js';
import {
	ELEVATION_RAMP,
	reliefColour,
	reliefExaggeration,
	sampleRamp,
	shadeRelief,
	terrainExaggeration
} from '../../src/lib/rendering/fieldImage.js';
import { latticeLat, latticeLon, tileBounds } from '../../src/lib/rendering/tiles/tileGrid.js';

let world: World;
let detail: WorldDetail;
/** A world reaching into the ice, with lakes. */
let icy: World;
let icyDetail: WorldDetail;

beforeAll(async () => {
	world = createWorld({ seed: 'zoom-tiles' });
	icy = createWorld({
		seed: 'a3',
		extent: { minX: -30, minY: 45, maxX: 30, maxY: 84 }
	});
	await Promise.all([runStale(world), runStale(icy)]);
	detail = createWorldDetail(snapshotForDetail(world));
	icyDetail = createWorldDetail(snapshotForDetail(icy));
});

const tileOf = (lon: number, lat: number, z: number) => {
	const n = 2 ** z;
	const x = Math.floor(((lon + 180) / 360) * n);
	const r = (lat * Math.PI) / 180;
	const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
	return { x, y };
};

/** Mask cells next to one of the other kind: places the coast passes. */
function* coastPoints() {
	const mask = world.fields.get(FIELD_LAND_MASK)!;
	const { extent, width, height } = mask;
	for (let r = 0; r < height; r += 3) {
		for (let c = 0; c < width - 1; c += 3) {
			const i = r * width + c;
			if (mask.data[i]! !== mask.data[i + 1]!) {
				yield [
					extent.minX + ((c + 1) / width) * (extent.maxX - extent.minX),
					extent.minY + ((r + 0.5) / height) * (extent.maxY - extent.minY)
				] as const;
			}
		}
	}
}

describe('vector tiles', () => {
	it('lets a shore cross from one tile into the next without a seam', () => {
		const z = detail.thresholdZoom + 3;
		const options = { contourInterval: 250, indexEvery: 4 };
		let checked = 0;
		for (const [lon, lat] of coastPoints()) {
			if (checked >= 3) break;
			const { x, y } = tileOf(lon, lat, z);
			const edgeLon = latticeLon(
				{ z, x, y, size: VECTOR_TILE_SAMPLES },
				(x + 1) * VECTOR_TILE_SAMPLES
			);
			const onEdge = (tile: ReturnType<typeof buildVectorTile>) =>
				tile.layers
					.shore!.flatMap((f) => (f.geometry as GeoJSON.LineString).coordinates)
					.filter(([px]) => Math.abs(px! - edgeLon) < 1e-9)
					.map(([px, py]) => `${px!.toFixed(10)},${py!.toFixed(10)}`)
					.sort();
			const left = onEdge(buildVectorTile(detail, z, x, y, options));
			if (left.length === 0) continue;
			const right = onEdge(buildVectorTile(detail, z, x + 1, y, options));
			expect(right).toEqual(left);
			checked += 1;
		}
		expect(checked).toBe(3);
	});

	it('encodes coast, contours and regions', () => {
		const [lon, lat] = coastPoints().next().value!;
		const z = detail.thresholdZoom + 1;
		const { x, y } = tileOf(lon, lat, z);
		const tile = buildVectorTile(detail, z, x, y, {
			contourInterval: 100,
			indexEvery: 4,
			regionProps: {}
		});
		expect(tile.layers.land!.length + tile.layers.water!.length).toBeGreaterThan(0);
		expect(tile.layers.shore!.length).toBeGreaterThan(0);
		expect(tile.layers.regions!.length).toBeGreaterThan(0);
		expect(tile.pbf.byteLength).toBeGreaterThan(100);
	});
});

/** The zoom whose tiles are drawn at a level. */
const zoomOfLevel = (d: WorldDetail, level: number): number => {
	let z = Math.floor(d.thresholdZoom);
	while (d.levelForZoom(z) < level) z++;
	return z;
};
const linesOf = (features: GeoJSON.Feature[]): Position[][] =>
	features.flatMap(({ geometry }) =>
		geometry.type === 'LineString'
			? [geometry.coordinates as Position[]]
			: geometry.type === 'Polygon'
				? (geometry.coordinates as Position[][])
				: []
	);
/** Where lines cross a meridian, as latitudes, sorted. */
const crossings = (lines: Position[][], lon: number): number[] =>
	lines
		.flatMap((line) =>
			line.slice(1).flatMap((b, i) => {
				const a = line[i]!;
				if (a[0] < lon === b[0] < lon) return [];
				return [a[1] + ((b[1] - a[1]) * (lon - a[0])) / (b[0] - a[0])];
			})
		)
		.sort((a, b) => a - b);
/** Distance from a point to the nearest of some lines, in lattice steps. */
const stepsTo = ([x, y]: Position, lines: Position[][], step: number): number => {
	const squeeze = Math.cos((y * Math.PI) / 180);
	let best = Infinity;
	for (const line of lines) {
		for (let i = 1; i < line.length; i++) {
			const ax = (line[i - 1]![0] - x) * squeeze;
			const ay = line[i - 1]![1] - y;
			const dx = (line[i]![0] - x) * squeeze - ax;
			const dy = line[i]![1] - y - ay;
			const length = dx * dx + dy * dy;
			const t = length > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length)) : 0;
			best = Math.min(best, Math.hypot(ax + dx * t, ay + dy * t));
		}
	}
	return best / (step * squeeze);
};
const plain = { contourInterval: 0, indexEvery: 4 };
/** Points of the lakes' detailed shores at level 8, one on the east of each row of cells. */
const lakeShores = (of: World, d: WorldDetail): Position[] => {
	const { field } = storedLakes(of)!;
	const { data, grid } = field;
	const { extent, width, height } = rasterSpec(grid);
	const cellX = (extent.maxX - extent.minX) / width;
	const out: Position[] = [];
	data.forEach((v, i) => {
		if (!(v > 0) || data[i + 1]! > 0) return;
		const lat =
			extent.minY + ((Math.floor(i / width) + 0.5) / height) * (extent.maxY - extent.minY);
		// Cell centres keep their side of the shore at every level.
		let inside = extent.minX + ((i % width) + 0.5) * cellX;
		let outside = inside + cellX;
		for (let k = 0; k < 30; k++) {
			const lon = (inside + outside) / 2;
			if (d.lakePotential(lon, lat, 8) > 0) inside = lon;
			else outside = lon;
		}
		out.push([inside, lat]);
	});
	return out;
};

describe('water in tiles', () => {
	it('lets rivers and lake shores cross from one tile into the next without a seam', () => {
		for (const layer of ['rivers', 'lakes'] as const) {
			const z = zoomOfLevel(icyDetail, 8);
			// Points of the detailed lines, to find tile edges they cross; round a
			// lake, which has few, the tiles about each one too.
			const tile = 360 / 2 ** z;
			const about = [-2, -1, 0, 1, 2];
			const places =
				layer === 'rivers'
					? icyDetail.rivers.flatMap((r, i) => (r.order > 1 ? icyDetail.riverLine(i, 3) : []))
					: lakeShores(icy, icyDetail).flatMap(([lon, lat]) =>
							about.map((k): Position => [lon, lat + (k * tile) / 2])
						);
			expect(places.length).toBeGreaterThan(0);
			let checked = 0;
			for (let k = 0; k < places.length && checked < 6; k++) {
				const [lon, lat] = places[k]!;
				const { x, y } = tileOf(lon, lat, z);
				const edge = latticeLon({ z, x: x + 1, y, size: VECTOR_TILE_SAMPLES }, (x + 1) * 128);
				const [south, north] = [
					latticeLat({ z, x, y, size: 1 }, y + 1),
					latticeLat({ z, x, y, size: 1 }, y)
				];
				const within = (tile: ReturnType<typeof buildVectorTile>) =>
					crossings(linesOf(tile.layers[layer]!), edge).filter((v) => v > south && v < north);
				const left = within(buildVectorTile(icyDetail, z, x, y, plain));
				if (left.length === 0) continue;
				const right = within(buildVectorTile(icyDetail, z, x + 1, y, plain));
				expect(right.length, `${layer} ${z}/${x}/${y}`).toBe(left.length);
				left.forEach((v, i) => expect(Math.abs(v - right[i]!)).toBeLessThan(1e-9));
				checked++;
			}
			expect(checked, layer).toBeGreaterThan(2);
		}
	});

	it('ends rivers on the shore as drawn in the same tile', () => {
		let mouths = 0;
		for (const [index, river] of detail.rivers.entries()) {
			if (river.tail !== 'sea' || mouths >= 12) continue;
			const z = zoomOfLevel(detail, 8);
			const end = detail.riverLine(index, 8).at(-1);
			if (!end) continue;
			const { x, y } = tileOf(end[0], end[1], z);
			const tile = buildVectorTile(detail, z, x, y, plain);
			const line = linesOf(tile.layers.rivers!.filter((f) => f.properties.edgeId === river.id));
			expect(line.length).toBeGreaterThan(0);
			const lattice = { z, x, y, size: VECTOR_TILE_SAMPLES };
			const step = latticeLon(lattice, 1) - latticeLon(lattice, 0);
			const mouth = line.at(-1)!.at(-1)!;
			expect(stepsTo(mouth, linesOf(tile.layers.shore!), step), river.id).toBeLessThan(0.1);
			// It barely moves from the detailed shore itself.
			expect(Math.hypot(mouth[0] - end[0], mouth[1] - end[1])).toBeLessThan(2 * step);
			mouths++;
		}
		expect(mouths).toBeGreaterThan(5);
	});

	it('keeps rivers their reach, order and intermittence, and lakes their identity', () => {
		const lakes = storedLakes(icy)!;
		const z = zoomOfLevel(icyDetail, 3);
		const seen = new Set<string>();
		let rivers = 0;
		const shores = lakeShores(icy, icyDetail);
		for (let k = 0; k < shores.length; k += Math.ceil(shores.length / 20)) {
			const [lon, lat] = shores[k]!;
			const { x, y } = tileOf(lon, lat, z);
			const tile = buildVectorTile(icyDetail, z, x, y, plain);
			for (const f of tile.layers.rivers!) {
				const { order, intermittent } = icyDetail.rivers.find((r) => r.id === f.properties.edgeId)!;
				rivers++;
				expect(f.properties).toEqual({ edgeId: f.properties.edgeId, order, intermittent });
			}
			for (const f of tile.layers.lakes!) {
				const lake = lakes.list.find((l) => l.id === f.properties.lakeId)!;
				expect(f.properties.kind).toBe(lake.kind);
				expect(f.properties.color).toBe(LAKE_COLORS[lake.kind]);
				seen.add(lake.id);
			}
		}
		expect(seen.size).toBeGreaterThan(0);
		expect(rivers).toBeGreaterThan(0);
	});

	it('stops sea ice at the shore as drawn, never on land', () => {
		const z = zoomOfLevel(icyDetail, 8);
		const mask = icy.fields.get(FIELD_LAND_MASK)!;
		const { extent, width, height } = mask;
		const cover = snapshotForDetail(icy).seaIce!;
		let along = 0;
		let tiles = 0;
		for (let r = height - 2; r > 0 && tiles < 12; r--) {
			for (let c = 1; c < width - 1 && tiles < 12; c += 7) {
				const i = r * width + c;
				if (mask.data[i]! === mask.data[i + 1]!) continue;
				const lon = extent.minX + ((c + 1) / width) * (extent.maxX - extent.minX);
				const lat = extent.minY + ((r + 0.5) / height) * (extent.maxY - extent.minY);
				if (sampleBicubic(cover, lon, lat) < 0.5) continue;
				const { x, y } = tileOf(lon, lat, z);
				const tile = buildVectorTile(icyDetail, z, x, y, plain);
				const ice = linesOf(tile.layers.seaIce!).flat();
				if (ice.length === 0) continue;
				tiles++;
				const lattice = { z, x, y, size: VECTOR_TILE_SAMPLES };
				const step = latticeLon(lattice, 1) - latticeLon(lattice, 0);
				const shore = linesOf(tile.layers.shore!);
				const box = tileBounds(lattice);
				for (const p of ice) {
					if (p[0] <= box.minX || p[0] >= box.maxX) continue;
					if (p[1] <= box.minY || p[1] >= box.maxY) continue;
					// Well inside the ice's cover, only the shore ends it: on land by
					// the detail only as far as the drawn shore itself is.
					const coastal = sampleBicubic(cover, p[0], p[1]) > 0.3;
					if (!coastal && icyDetail.potential(p[0], p[1], 8) <= 0) continue;
					expect(stepsTo(p, shore, step), `${p}`).toBeLessThan(0.1);
					along++;
				}
			}
		}
		expect(along).toBeGreaterThan(50);
	});

	it('draws no contour across a lake, at level 6 and at far zoom', () => {
		const lakes = storedLakes(icy)!;
		const { extent, width, height } = rasterSpec(lakes.field.grid);
		const centre = (i: number): Position => [
			extent.minX + (((i % width) + 0.5) / width) * (extent.maxX - extent.minX),
			extent.minY + ((Math.floor(i / width) + 0.5) / height) * (extent.maxY - extent.minY)
		];
		const z = zoomOfLevel(icyDetail, 6);
		let vertices = 0;
		let beside = 0;
		const shoreCells: number[] = [];
		lakes.field.data.forEach((v, i) => {
			if (v > 0 && !(lakes.field.data[i + 1]! > 0)) shoreCells.push(i);
		});
		for (let k = 0; k < shoreCells.length; k += Math.ceil(shoreCells.length / 12)) {
			const [lon, lat] = centre(shoreCells[k]!);
			const { x, y } = tileOf(lon, lat, z);
			const tile = buildVectorTile(icyDetail, z, x, y, { contourInterval: 10, indexEvery: 4 });
			for (const [px, py] of linesOf(tile.layers.contours!).flat()) {
				vertices++;
				if (icyDetail.nearLake(px, py)) beside++;
				expect(icyDetail.lakeAt(px, py, 6), `${px},${py}`).toBeUndefined();
			}
		}
		expect(vertices).toBeGreaterThan(500);
		expect(beside).toBeGreaterThan(50);

		// Far away: no line further than a cell into the stored lake cells.
		const far = contourFeatures(
			traceContourLines(
				icy.fields.get(FIELD_HEIGHT)!,
				{ ...DEFAULT_CONTOURS, interval: 10, depthInterval: 10, simplify: 0 },
				lakes
			)
		);
		const inLake = (c: number, r: number) =>
			c >= 0 && r >= 0 && c < width && r < height && lakes.field.data[r * width + c]! > 0;
		let deep = 0;
		for (const f of far.features) {
			for (const [px, py] of (
				f.geometry as GeoJSON.MultiLineString
			).coordinates.flat() as Position[]) {
				const c = Math.floor(((px - extent.minX) / (extent.maxX - extent.minX)) * width);
				const r = Math.floor(((py - extent.minY) / (extent.maxY - extent.minY)) * height);
				let all = true;
				for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) all &&= inLake(c + i, r + j);
				if (all) deep++;
			}
		}
		expect(deep).toBe(0);
	});
});

/**
 * The value a contour's paint gives a feature: just the operators it uses,
 * with colours read as their red, 0 to 1.
 */
function evaluate(expression: unknown, properties: Record<string, unknown>): unknown {
	if (typeof expression === 'string' && /^#[0-9a-f]{6}$/i.test(expression)) {
		return parseInt(expression.slice(1, 3), 16) / 255;
	}
	if (!Array.isArray(expression)) return expression;
	const [op, ...args] = expression as [string, ...unknown[]];
	const value = (e: unknown) => evaluate(e, properties);
	const numbers = () => args.map((a) => value(a) as number) as [number, number];
	switch (op) {
		case 'get':
			return properties[args[0] as string];
		case 'has':
			return (args[0] as string) in properties;
		case '==':
			return value(args[0]) === value(args[1]);
		case 'case':
			for (let i = 0; i + 1 < args.length; i += 2) if (value(args[i])) return value(args[i + 1]);
			return value(args.at(-1));
		case '*':
			return numbers().reduce((a, b) => a * b, 1);
		case '-':
			return numbers()[0] - numbers()[1];
		case '/':
			return numbers()[0] / numbers()[1];
		case 'round':
			return Math.round(numbers()[0]);
		case 'cos':
			return Math.cos(numbers()[0]);
		case 'interpolate': {
			const x = value(args[1]) as number;
			const stops = args.slice(2);
			let i = 0;
			while (i + 4 < stops.length && x > (stops[i + 2] as number)) i += 2;
			const [x0, y0, x1, y1] = [stops[i], value(stops[i + 1]), stops[i + 2], value(stops[i + 3])];
			const t = (x - (x0 as number)) / ((x1 as number) - (x0 as number));
			return (y0 as number) + Math.min(1, Math.max(0, t)) * ((y1 as number) - (y0 as number));
		}
		default:
			throw new Error(`Contour paint uses "${op}", which this test cannot evaluate`);
	}
}

describe('contours in tiles', () => {
	it('trace generalised contours that keep to the detailed land', () => {
		const z = detail.thresholdZoom + 4;
		const level = detail.levelForZoom(z);
		let vertices = 0;
		let tiles = 0;
		for (const [lon, lat] of coastPoints()) {
			if (tiles >= 4) break;
			tiles++;
			const { x, y } = tileOf(lon, lat, z);
			const lattice = { z, x, y, size: VECTOR_TILE_SAMPLES };
			const stepX = latticeLon(lattice, 1) - latticeLon(lattice, 0);
			const tile = buildVectorTile(detail, z, x, y, { contourInterval: 50, indexEvery: 4 });
			for (const f of tile.layers.contours!) {
				if ((f.properties.level as number) <= 0) continue;
				for (const [px, py] of (f.geometry as GeoJSON.LineString).coordinates) {
					vertices++;
					// At sea by the detailed coast at most within one lattice step of land.
					let land = false;
					for (const [dx, dy] of [
						[0, 0],
						[1, 0],
						[-1, 0],
						[0, 1],
						[0, -1]
					]) {
						land ||= detail.isLand(px! + dx! * stepX, py! + dy! * stepX, level);
					}
					expect(land, `${px},${py}`).toBe(true);
				}
			}
		}
		expect(vertices).toBeGreaterThan(50);
	});

	it('mark each stretch of contour with how its slope faces the light, at close and far zoom', () => {
		// Round a cone: the ground falls outwards.
		const ring: [number, number][] = Array.from({ length: 129 }, (_, k) => {
			const a = (k / 128) * 2 * Math.PI;
			return [Math.cos(a), Math.sin(a)];
		});
		const runs = splitByAspect(ring, (x, y) => [-x, -y]);
		const aspectAt = (x: number, y: number) =>
			runs.find((r) => r.points.some(([px, py]) => Math.hypot(px - x, py - y) < 0.03))!.aspect;
		expect(aspectAt(-Math.SQRT1_2, Math.SQRT1_2)).toBe(315);
		expect(aspectAt(Math.SQRT1_2, -Math.SQRT1_2)).toBe(135);
		expect(aspectAt(0, 1)).toBe(0);
		expect(new Set(runs.map((r) => r.aspect)).size).toBe(16);
		for (let i = 1; i < runs.length; i++) {
			expect(runs[i]!.points[0]).toEqual(runs[i - 1]!.points.at(-1));
			expect(runs[i]!.aspect).not.toBe(runs[i - 1]!.aspect);
		}
		expect(aspectOf([0, 0])).toBeUndefined();

		// Lit from the north-west on a map with north up, from the north-east
		// on one turned to face east: the top-left of the screen both times.
		const brightness = (aspect: number | undefined, bearing: number) => {
			const properties = { kind: 'elevation', ...(aspect === undefined ? {} : { aspect }) };
			const colour = evaluate(contourPaint('illuminated', bearing)['line-color'], properties);
			return colour as number;
		};
		for (const [bearing, light] of [
			[0, 315],
			[90, 45],
			[-90, 225]
		] as const) {
			expect(brightness(light, bearing)).toBeGreaterThan(0.9);
			expect(brightness((light + 180) % 360, bearing)).toBeLessThan(0.2);
			expect(brightness((light + 90) % 360, bearing)).toBeCloseTo(
				brightness(undefined, bearing),
				5
			);
			expect(viewLightDirections(bearing)[0]).toBe(light);
		}

		const z = detail.thresholdZoom + 3;
		const [lon, lat] = coastPoints().next().value!;
		const { x, y } = tileOf(lon, lat, z);
		const tile = buildVectorTile(detail, z, x, y, { contourInterval: 50, indexEvery: 4 });
		expect(tile.layers.contours!.length).toBeGreaterThan(0);
		for (const f of tile.layers.contours!) {
			if (f.properties.label === true) continue;
			const aspect = f.properties.aspect as number | undefined;
			if (aspect !== undefined) expect(aspect % 22.5).toBe(0);
		}
		const far = stretchFeatures(
			traceContourLines(world.fields.get(FIELD_HEIGHT)!, DEFAULT_CONTOURS)
		);
		const classes = new Set(far.features.map((f) => f.properties.aspect));
		expect(classes.size).toBeGreaterThan(5);
	});

	it('mark index lines by their height, also on tiles across the coast', () => {
		// The levels skip sea level, so a tile whose lowest line is at -250 m
		// has -250 and 250 as its first two: they are not the interval apart.
		let across = 0;
		for (const z of [detail.thresholdZoom + 2, detail.thresholdZoom + 3]) {
			for (const [lon, lat] of coastPoints()) {
				if (across >= 3) break;
				const { x, y } = tileOf(lon, lat, z);
				const tile = buildVectorTile(detail, z, x, y, { contourInterval: 250, indexEvery: 4 });
				const levels = tile.layers.contours!.map((f) => f.properties.level as number);
				if (Math.min(...levels) !== -250 || Math.max(...levels) < 1000) continue;
				across++;
				for (const f of tile.layers.contours!) {
					const level = f.properties.level as number;
					const index = f.properties.label === true || f.properties.index === true;
					expect(index, `level ${level}`).toBe(Math.abs(level) % 1000 === 0);
				}
			}
		}
		expect(across).toBeGreaterThan(0);
	});

	it('carry whole index lines for height labels over the highest range', () => {
		const height = world.fields.get(FIELD_HEIGHT)!;
		const { extent } = world.metadata;
		let top = 0;
		for (let i = 1; i < height.data.length; i++) if (height.data[i]! > height.data[top]!) top = i;
		const cellX = (extent.maxX - extent.minX) / height.width;
		const cellY = (extent.maxY - extent.minY) / height.height;
		const lon = extent.minX + ((top % height.width) + 0.5) * cellX;
		// Rows run north from the world's southern edge.
		const lat = extent.minY + (Math.floor(top / height.width) + 0.5) * cellY;
		const z = detail.thresholdZoom + 2;
		const { x, y } = tileOf(lon, lat, z);
		const tile = buildVectorTile(detail, z, x, y, { contourInterval: 50, indexEvery: 4 });
		const all = tile.layers.contours!;
		const labels = all.filter((f) => f.properties.label === true);
		const stretches = all.filter((f) => f.properties.label !== true);
		expect(labels.length).toBeGreaterThan(0);
		const indexLevels = new Set(
			stretches.filter((f) => f.properties.index === true).map((f) => f.properties.level)
		);
		expect(new Set(labels.map((f) => f.properties.level))).toEqual(indexLevels);
		const segments = (features: typeof all) =>
			new Set(
				features.flatMap((f) => {
					const line = (f.geometry as GeoJSON.LineString).coordinates;
					return line.slice(1).map((b, i) => JSON.stringify([line[i], b]));
				})
			);
		for (const level of indexLevels) {
			const whole = labels.filter((f) => f.properties.level === level);
			for (const f of whole) {
				expect(f.properties.height).toBe(Math.abs(level as number));
				expect(f.properties.kind).toBe((level as number) > 0 ? 'elevation' : 'depth');
				expect(f.properties.aspect).toBeUndefined();
			}
			const parts = stretches.filter((f) => f.properties.level === level);
			expect(whole.length).toBeLessThanOrEqual(parts.length);
			expect(segments(whole)).toEqual(segments(parts));
		}
	});
});

describe('relief tiles', () => {
	const size = RELIEF_TILE_SIZE;

	it('draw each pixel the same whichever tile it falls in', () => {
		const [lon, lat] = coastPoints().next().value!;
		const z = detail.thresholdZoom + 4;
		const { x, y } = tileOf(lon, lat, z);
		const left = buildReliefPixels(detail, z, x, y, true);
		const right = buildReliefPixels(detail, z, x + 1, y, true);
		// A tile's worth of pixels straddling the two, half from each.
		const straddle = renderRelief(detail, z, x * size + size / 2, y * size, size, size, true);
		for (let j = 0; j < size; j += 7) {
			for (let i = 0; i < size; i++) {
				const fromLeft = i < size / 2;
				const source = fromLeft ? left : right;
				const si = fromLeft ? i + size / 2 : i - size / 2;
				for (let c = 0; c < 4; c++) {
					expect(straddle[(j * size + i) * 4 + c]).toBe(source[(j * size + si) * 4 + c]);
				}
			}
		}
	});

	it('colour lowlands by the elevation ramp, unshaded when asked', () => {
		const [lon, lat] = coastPoints().next().value!;
		const z = detail.thresholdZoom + 2;
		const { x, y } = tileOf(lon, lat, z);
		const pixels = buildReliefPixels(detail, z, x, y, false);
		const lattice = { z, x, y, size };
		const level = detail.levelForZoom(z - 1);
		let lowland = 0;
		for (let k = 0; k < 100; k++) {
			const i = (k * 37) % size;
			const j = (k * 53) % size;
			const e = detail.elevation(
				latticeLon(lattice, x * size + i + 0.5),
				latticeLat(lattice, y * size + j + 0.5),
				level
			);
			if (e > 1200) continue;
			lowland++;
			const [r, g, b] = sampleRamp(ELEVATION_RAMP, e);
			const p = (j * size + i) * 4;
			expect([pixels[p], pixels[p + 1], pixels[p + 2], pixels[p + 3]]).toEqual([
				Math.round(r),
				Math.round(g),
				Math.round(b),
				255
			]);
		}
		expect(lowland).toBeGreaterThan(50);
	});

	it('keep lowland colours, and place snow and rock by the climate up high', () => {
		// Below 1,200 m, the elevation colours as before, whatever the climate or slope.
		for (let e = -6000; e <= 1200; e += 37) {
			for (const [t, slope] of [
				[-20, 0],
				[5, 0.3],
				[30, 2]
			] as const) {
				expect(reliefColour(e, t, slope)).toEqual(sampleRamp(ELEVATION_RAMP, e));
			}
		}
		const snow = reliefColour(2500, -3, 0.1);
		expect(Math.min(...snow)).toBeGreaterThan(235);
		expect(Math.min(...reliefColour(1800, -2, 0.2))).toBeGreaterThan(235);
		// No snow until the warmest month is below freezing.
		expect(reliefColour(2500, 0, 0.1)).toEqual(reliefColour(2500, 3, 0.1));
		// Warm: no snow, whatever the slope.
		for (const slope of [0, 0.5, 1]) {
			expect(Math.min(...reliefColour(2500, 15, slope))).toBeLessThan(200);
		}
		// Above the treeline but not frozen: rock, greyer than the elevation colour.
		const rock = reliefColour(2000, 5, 0.2);
		const grey = (c: number[]) => Math.max(...c) - Math.min(...c);
		expect(grey(rock)).toBeLessThan(grey(sampleRamp(ELEVATION_RAMP, 2000)));
		// Steeper than about 40 degrees, above the snowline: rock, not snow.
		const face = reliefColour(3000, -8, 1);
		expect(Math.min(...face)).toBeLessThan(200);
		expect(grey(face)).toBeLessThan(20);
		// The blend is gradual: a little warmer, a little less snow.
		const partly = reliefColour(2500, -1, 0.1);
		expect(partly[0]).toBeLessThan(snow[0]!);
		expect(partly[0]).toBeGreaterThan(reliefColour(2500, 3, 0.1)[0]!);
	});

	it('cover the cold one of two equal summits in snow and leave the warm one rock', () => {
		const snapshot = snapshotForDetail(world);
		const field = snapshot.height!;
		const { minX, maxX } = rasterSpec(field.grid).extent;
		const middle = (minX + maxX) / 2;
		// A high flat plateau, all land; its summer temperature cold in the west, mild in the east.
		const summer = new Float32Array(
			rasterSpec(field.grid).width * rasterSpec(field.grid).height
		).map((_, i) => (i % rasterSpec(field.grid).width < rasterSpec(field.grid).width / 2 ? -8 : 5));
		const plateau = createWorldDetail({
			...snapshot,
			height: { ...field, data: field.data.map(() => 3000) },
			potential: { ...snapshot.potential!, data: snapshot.potential!.data.map(() => 1) },
			summer: { ...field, data: summer },
			rivers: []
		});
		const z = 4;
		const colourAt = (lon: number) => {
			const lat = (rasterSpec(field.grid).extent.minY + rasterSpec(field.grid).extent.maxY) / 2;
			const { x, y } = tileOf(lon, lat, z);
			const pixels = buildReliefPixels(plateau, z, x, y, true);
			const lattice = { z, x, y, size };
			let i = 0;
			while (latticeLon(lattice, x * size + i + 0.5) < lon) i++;
			let j = 0;
			while (latticeLat(lattice, y * size + j + 0.5) > lat) j++;
			const p = (j * size + i) * 4;
			return [pixels[p]!, pixels[p + 1]!, pixels[p + 2]!];
		};
		const cold = colourAt(minX + (middle - minX) * 0.4);
		const warm = colourAt(middle + (maxX - middle) * 0.6);
		expect(Math.min(...cold)).toBeGreaterThan(235);
		expect(Math.max(...warm)).toBeLessThan(200);
	});

	it('keep the exact elevation colour on flat ground when shaded', () => {
		// A world all land at one height: every pixel is flat ground.
		const snapshot = snapshotForDetail(world);
		const flatDetail = createWorldDetail({
			...snapshot,
			height: { ...snapshot.height!, data: snapshot.height!.data.map(() => 300) },
			potential: { ...snapshot.potential!, data: snapshot.potential!.data.map(() => 1) },
			rivers: []
		});
		const [r, g, b] = sampleRamp(ELEVATION_RAMP, 300);
		const [lon, lat] = coastPoints().next().value!;
		// Far zoom, level 0: no fine relief, so the ground is truly flat.
		const z = 3;
		const { x, y } = tileOf(lon, lat, z);
		const shaded = buildReliefPixels(flatDetail, z, x, y, true);
		let opaque = 0;
		for (let p = 0; p < shaded.length; p += 4) {
			if (shaded[p + 3] === 0) continue;
			opaque++;
			expect([shaded[p], shaded[p + 1], shaded[p + 2]]).toEqual([
				Math.round(r),
				Math.round(g),
				Math.round(b)
			]);
		}
		expect(opaque).toBeGreaterThan(1000);
		expect(shadeRelief(0, 0, 10)).toBe(1);
		// High flat ground too, snow or rock: shading leaves it its unshaded colour.
		const highDetail = createWorldDetail({
			...snapshot,
			height: { ...snapshot.height!, data: snapshot.height!.data.map(() => 3000) },
			potential: { ...snapshot.potential!, data: snapshot.potential!.data.map(() => 1) },
			rivers: []
		});
		expect(buildReliefPixels(highDetail, z, x, y, true)).toEqual(
			buildReliefPixels(highDetail, z, x, y, false)
		);
	});

	it('stretch 3D relief by the zoom: strongly from afar, true to scale up close, smoothly', () => {
		// A region preset fills the view at about zoom 3 to 4.
		expect(terrainExaggeration(4)).toBeGreaterThanOrEqual(3);
		for (let zoom = 0; zoom <= 22; zoom += 0.25) {
			const here = terrainExaggeration(zoom);
			const next = terrainExaggeration(zoom + 0.25);
			expect(here).toBeGreaterThanOrEqual(1);
			expect(here).toBeLessThanOrEqual(10);
			expect(next).toBeLessThanOrEqual(here);
			expect(here / next).toBeLessThan(1.2);
			if (zoom >= 12) expect(here).toBe(1);
		}
	});

	it('shade a slope less up close, and keep slopes away from the light readable', () => {
		// How strongly a slope is shaded: the contrast between it facing the
		// light (north-west) and facing away (south-east).
		const contrast = (slope: number, zoom: number) =>
			shadeRelief(slope * Math.SQRT1_2, -slope * Math.SQRT1_2, zoom) -
			shadeRelief(-slope * Math.SQRT1_2, slope * Math.SQRT1_2, zoom);
		expect(reliefExaggeration(13)).toBeLessThan(reliefExaggeration(7));
		for (let zoom = 0; zoom <= 20; zoom += 0.5) {
			expect(reliefExaggeration(zoom)).toBeLessThanOrEqual(20);
			expect(reliefExaggeration(zoom + 0.5)).toBeLessThanOrEqual(reliefExaggeration(zoom));
		}
		// Gentle and moderate slopes, short of where shading saturates.
		for (const slope of [0.005, 0.02, 0.05]) {
			expect(contrast(slope, 13), `slope ${slope}`).toBeLessThan(contrast(slope, 7));
			expect(contrast(slope, 13)).toBeGreaterThan(0);
		}
		// Facing south-east, steep: darker than flat, never black.
		const away = shadeRelief(-2 * Math.SQRT1_2, 2 * Math.SQRT1_2, 7);
		expect(away).toBeLessThan(1);
		expect(away).toBeGreaterThanOrEqual(0.35);
		// Facing the light, steep: as bright as flat ground, not dulled.
		for (const zoom of [2, 7, 13]) {
			expect(shadeRelief(0.5 * Math.SQRT1_2, -0.5 * Math.SQRT1_2, zoom)).toBeGreaterThan(0.9);
		}
	});

	it('leave the outside of a bounded world transparent', () => {
		const { extent } = world.metadata;
		// A tile straddling the world's western edge.
		const z = 5;
		const { x, y } = tileOf(extent.minX, (extent.minY + extent.maxY) / 2, z);
		const pixels = buildReliefPixels(detail, z, x, y, true);
		const lattice = { z, x, y, size };
		let inside = 0;
		let outside = 0;
		for (let i = 0; i < size; i++) {
			const lon = latticeLon(lattice, x * size + i + 0.5);
			const alpha = pixels[(128 * size + i) * 4 + 3];
			if (lon < extent.minX) {
				expect(alpha).toBe(0);
				outside += 1;
			} else {
				expect(alpha).toBe(255);
				inside += 1;
			}
		}
		expect(inside).toBeGreaterThan(0);
		expect(outside).toBeGreaterThan(0);
	});
});
