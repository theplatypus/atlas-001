import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { FIELD_HEIGHT, FIELD_LAND_MASK } from '../../src/lib/world/model/types.js';
import { facingOf, splitByFacing } from '../../src/lib/rendering/facing.js';
import { DEFAULT_CONTOURS, traceContours } from '../../src/lib/rendering/contours.js';
import type { World } from '../../src/lib/world/model/types.js';
import { createWorldDetail, snapshotForDetail } from '../../src/lib/world/detail/index.js';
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
import { latticeLat, latticeLon } from '../../src/lib/rendering/tiles/tileGrid.js';

let world: World;
let detail: WorldDetail;

beforeAll(async () => {
	world = createWorld({ seed: 'zoom-tiles' });
	await runStale(world);
	detail = createWorldDetail(snapshotForDetail(world));
}, 60_000);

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
		// Round a cone: the ground falls outwards, so the north-west side faces the light.
		const ring: [number, number][] = Array.from({ length: 65 }, (_, k) => {
			const a = (k / 64) * 2 * Math.PI;
			return [Math.cos(a), Math.sin(a)];
		});
		const runs = splitByFacing(ring, (x, y) => [-x, -y]);
		const facingAt = (x: number, y: number) =>
			runs.find((r) => r.points.some(([px, py]) => Math.hypot(px - x, py - y) < 0.05))!.facing;
		expect(facingAt(-Math.SQRT1_2, Math.SQRT1_2)).toBe(1);
		expect(facingAt(Math.SQRT1_2, -Math.SQRT1_2)).toBe(-1);
		expect(new Set(runs.map((r) => r.facing)).size).toBe(9);
		for (let i = 1; i < runs.length; i++) {
			expect(runs[i]!.points[0]).toEqual(runs[i - 1]!.points.at(-1));
			expect(runs[i]!.facing).not.toBe(runs[i - 1]!.facing);
		}
		expect(facingOf([0, 0])).toBe(0);

		const z = detail.thresholdZoom + 3;
		const [lon, lat] = coastPoints().next().value!;
		const { x, y } = tileOf(lon, lat, z);
		const tile = buildVectorTile(detail, z, x, y, { contourInterval: 50, indexEvery: 4 });
		expect(tile.layers.contours!.length).toBeGreaterThan(0);
		for (const f of tile.layers.contours!) {
			if (f.properties.label === true) continue;
			expect(Math.abs(f.properties.facing as number)).toBeLessThanOrEqual(1);
		}
		const far = traceContours(world.fields.get(FIELD_HEIGHT)!, world.metadata.extent, {
			...DEFAULT_CONTOURS
		});
		const classes = new Set(
			far.features.filter((f) => f.properties.label !== true).map((f) => f.properties.facing)
		);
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
				expect(f.properties.facing).toBeUndefined();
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
		const { minX, maxX } = field.extent;
		const middle = (minX + maxX) / 2;
		// A high flat plateau, all land; its summer temperature cold in the west, mild in the east.
		const summer = new Float32Array(field.width * field.height).map((_, i) =>
			i % field.width < field.width / 2 ? -8 : 5
		);
		const plateau = createWorldDetail({
			...snapshot,
			height: { ...field, data: field.data.map(() => 3000) },
			potential: { ...snapshot.potential!, data: snapshot.potential!.data.map(() => 1) },
			summer: { ...field, data: summer },
			rivers: []
		});
		const z = 4;
		const colourAt = (lon: number) => {
			const lat = (field.extent.minY + field.extent.maxY) / 2;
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
