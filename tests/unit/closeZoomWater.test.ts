import { rasterSpec } from '../../src/lib/world/fields/grid.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import type { World } from '../../src/lib/world/model/types.js';
import {
	FIELD_BIOME,
	FIELD_HEIGHT,
	FIELD_LAKES,
	GRAPH_BIOME_MAP
} from '../../src/lib/world/model/types.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { BIOME_INDEX } from '../../src/lib/world/biome/biomes.js';
import {
	createWorldDetail,
	sampleBicubic,
	snapshotForDetail
} from '../../src/lib/world/detail/index.js';
import type {
	Bounds,
	DetailLake,
	DetailRiver,
	DetailSnapshot,
	WorldDetail
} from '../../src/lib/world/detail/index.js';
import { valleyHalfWidth } from '../../src/lib/world/detail/valleys.js';
import { traceAreas } from '../../src/lib/world/generation/vector/contour.js';

interface Place {
	world: World;
	snapshot: DetailSnapshot;
	detail: WorldDetail;
	cell: number;
}

const place = async (options: Parameters<typeof createWorld>[0]): Promise<Place> => {
	const world = createWorld(options);
	await runStale(world);
	const snapshot = snapshotForDetail(world);
	const { minX, maxX } = snapshot.extent;
	return {
		world,
		snapshot,
		detail: createWorldDetail(snapshot),
		cell: (maxX - minX) / rasterSpec(snapshot.height!.grid).width
	};
};

let region: Place;
let continent: Place;
let icy: Place;

beforeAll(async () => {
	[region, continent, icy] = await Promise.all([
		place({ seed: 'zoom-detail' }),
		place({ seed: 'bench-1', extent: { minX: -60, minY: -10, maxX: 60, maxY: 70 } }),
		place({ seed: 'zoom-detail', extent: { minX: -30, minY: 45, maxX: 30, maxY: 84 } })
	]);
});

const METRES_PER_DEGREE = 111_195;

const turnAt = (a: Position, b: Position, c: Position): number => {
	const ux = b[0] - a[0];
	const uy = b[1] - a[1];
	const vx = c[0] - b[0];
	const vy = c[1] - b[1];
	return (Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) * 180) / Math.PI;
};

const toSegment = (p: Position, a: Position, b: Position): number => {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const length = dx * dx + dy * dy;
	const t =
		length > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
	return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const toLine = (p: Position, line: Position[]): number => {
	let best = Infinity;
	for (let i = 1; i < line.length; i++) best = Math.min(best, toSegment(p, line[i - 1]!, line[i]!));
	return best;
};

/** Whether the skeleton shapes any of the ground around a place. */
const onSkeleton = ({ snapshot }: Place, [x, y]: Position): boolean => {
	const share = snapshot.skeleton?.share;
	if (!share) return false;
	const { data, grid } = share;
	const { extent, width, height } = rasterSpec(grid);
	const c = Math.floor(((x - extent.minX) / (extent.maxX - extent.minX)) * width);
	const r = Math.floor(((y - extent.minY) / (extent.maxY - extent.minY)) * height);
	for (let j = r - 2; j <= r + 2; j++) {
		for (let i = c - 2; i <= c + 2; i++) if ((data[j * width + i] ?? 0) > 0) return true;
	}
	return false;
};

/**
 * Whether the water covers the whole of a reach beyond a river's end: the
 * river then ends on that water's shore instead of at its node.
 */
const drowned = (
	{ snapshot, detail }: Place,
	r: number,
	end: 'head' | 'tail',
	level: number
): boolean => {
	const { source, target } = snapshot.rivers[r]!;
	return snapshot.rivers.some(
		(other, o) =>
			(end === 'tail' ? other.source === target : other.target === source) &&
			detail.riverLine(o, level).length === 0
	);
};

/**
 * Pairs of lines that cross or touch, away from an end of both: `a|b`, by
 * index, `a|a` for a line that crosses itself.
 */
const meetings = (lines: Position[][], bucket: number, touching: boolean): Set<string> => {
	const out = new Set<string>();
	const segments: [number, number, Position, Position][] = [];
	lines.forEach((line, r) => {
		for (let i = 1; i < line.length; i++) segments.push([r, i, line[i - 1]!, line[i]!]);
	});
	const side = (p: Position, q: Position, r: Position) =>
		Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
	const isEnd = (p: Position, r: number) => {
		const line = lines[r]!;
		return (
			Math.min(toSegment(p, line[0]!, line[0]!), toSegment(p, line.at(-1)!, line.at(-1)!)) < 1e-6
		);
	};
	const buckets = new Map<number, number[]>();
	const at = (v: number) => Math.floor((v + 400) / bucket);
	segments.forEach(([r, i, a, b], k) => {
		for (let u = at(Math.min(a[0], b[0])); u <= at(Math.max(a[0], b[0])); u++) {
			for (let v = at(Math.min(a[1], b[1])); v <= at(Math.max(a[1], b[1])); v++) {
				const key = u * 1e7 + v;
				const list = buckets.get(key);
				if (!list) {
					buckets.set(key, [k]);
					continue;
				}
				for (const m of list) {
					const [q, j, c, d] = segments[m]!;
					if (q === r && Math.abs(i - j) <= 1) continue;
					const crossing = side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
					const touch =
						touching &&
						[a, b].some((p) => toSegment(p, c, d) < 1e-6 && !(isEnd(p, r) && isEnd(p, q)));
					const back =
						touching &&
						[c, d].some((p) => toSegment(p, a, b) < 1e-6 && !(isEnd(p, r) && isEnd(p, q)));
					if (crossing || touch || back) out.add(`${Math.min(q, r)}|${Math.max(q, r)}`);
				}
				list.push(k);
			}
		}
	});
	return out;
};

describe('detailed rivers', () => {
	it('are their stored lines at level 0', () => {
		region.snapshot.rivers.forEach((river, r) => {
			expect(region.detail.riverLine(r, 0)).toEqual(river.points);
		});
	});

	it('have no corners up close, and pass every stored vertex', () => {
		const { snapshot, detail, cell } = region;
		let checked = 0;
		snapshot.rivers.forEach((river, r) => {
			if (river.distributary) return;
			const line = detail.riverLine(r, 6);
			for (let i = 1; i < line.length - 1; i++) {
				if (onSkeleton(region, line[i]!)) continue;
				expect(turnAt(line[i - 1]!, line[i]!, line[i + 1]!)).toBeLessThan(30);
				checked++;
			}
			// A reach cut at its mouth no longer passes the vertices beyond.
			if (river.tail !== undefined || river.head !== undefined) return;
			if (drowned(region, r, 'head', 6) || drowned(region, r, 'tail', 6)) return;
			for (const vertex of river.points) expect(toLine(vertex, line)).toBeLessThan(cell / 10);
		});
		expect(checked).toBeGreaterThan(10_000);
	});

	it('stay within a quarter of their valleys half-width of the stored line', () => {
		const { snapshot, detail, cell } = region;
		snapshot.rivers.forEach((river, r) => {
			if (river.tail !== undefined || river.head !== undefined) return;
			const bound = valleyHalfWidth(cell, river.order) / 4;
			for (const p of detail.riverLine(r, 5)) {
				expect(toLine(p, river.points)).toBeLessThanOrEqual(bound + 1e-9);
			}
		});
	});

	it('keep to their nodes', () => {
		const { snapshot, detail } = region;
		for (const level of [3, 6, 9]) {
			snapshot.rivers.forEach((river, r) => {
				const line = detail.riverLine(r, level);
				if (line.length === 0) return;
				if (river.head === undefined && !drowned(region, r, 'head', level)) {
					expect(line[0]).toEqual(river.points[0]);
				}
				if (river.tail === undefined && !drowned(region, r, 'tail', level)) {
					expect(line.at(-1)).toEqual(river.points.at(-1));
				}
			});
		}
	});

	it('are the same line for neighbouring tiles', () => {
		const { snapshot, detail } = region;
		const longest = snapshot.rivers
			.map((river, r) => ({ r, n: river.valley ? 0 : river.points.length }))
			.sort((a, b) => b.n - a.n)[0]!.r;
		const { points } = snapshot.rivers[longest]!;
		const [x, y] = points[Math.floor(points.length / 2)]!;
		const size = 0.05;
		const left: Bounds = { minX: x - size, maxX: x, minY: y - size, maxY: y + size };
		const right: Bounds = { minX: x, maxX: x + size, minY: y - size, maxY: y + size };
		const whole = createWorldDetail(snapshot).riverLine(longest, 8);
		let shown = 0;
		for (const box of [left, right]) {
			const near = createWorldDetail(snapshot).riverLine(longest, 8, box);
			const inside = (line: Position[]) =>
				line.filter(
					([px, py]) => px >= box.minX && px <= box.maxX && py >= box.minY && py <= box.maxY
				);
			expect(inside(near)).toEqual(inside(whole));
			expect(inside(detail.riverLine(longest, 8, box))).toEqual(inside(whole));
			shown += inside(near).length;
		}
		expect(shown).toBeGreaterThan(50);
	});

	it('cross nowhere the stored lines do not already meet', () => {
		const { snapshot, detail, cell } = continent;
		const stored = meetings(
			snapshot.rivers.map((river) => river.points),
			cell,
			true
		);
		for (const level of [3, 6]) {
			const lines = snapshot.rivers.map((_river, r) => detail.riverLine(r, level));
			const added = [...meetings(lines, cell / 2 ** (level - 1), false)].filter(
				(pair) => !stored.has(pair)
			);
			expect(added, `level ${level}`).toEqual([]);
		}
	});

	it('stay on their channel down a skeleton valley', () => {
		const { snapshot, detail } = region;
		let checked = 0;
		snapshot.rivers.forEach((river, r) => {
			if (!river.valley) return;
			for (const p of detail.riverLine(r, 6)) {
				if (!(sampleBicubic(snapshot.skeleton!.share, p[0], p[1]) > 0.02)) continue;
				expect(toLine(p, river.points)).toBeLessThan(1e-9);
				checked++;
			}
		});
		expect(checked).toBeGreaterThan(1000);
	});

	it('end on the detailed coast, with every other point on land', () => {
		const { snapshot, detail } = continent;
		let mouths = 0;
		snapshot.rivers.forEach((river, r) => {
			if (river.tail !== 'sea') return;
			const line = detail.riverLine(r, 8);
			if (line.length === 0) return;
			const [x, y] = line.at(-1)!;
			expect(Math.abs(detail.potential(x, y, 8)), river.id).toBeLessThan(1e-6);
			for (const p of line.slice(0, -1)) {
				if (!detail.isLand(p[0], p[1], 8)) expect.fail(`${river.id} runs into the sea at ${p}`);
			}
			mouths++;
		});
		expect(mouths).toBeGreaterThan(300);
	});

	it('start and end on the detailed shores of lakes', () => {
		const { snapshot, detail } = continent;
		let ends = 0;
		snapshot.rivers.forEach((river, r) => {
			const line = detail.riverLine(r, 6);
			if (line.length === 0) return;
			for (const [water, p] of [
				[river.head, line[0]!],
				[river.tail, line.at(-1)!]
			] as const) {
				if (typeof water !== 'number') continue;
				expect(Math.abs(detail.lakePotential(p[0], p[1], 6)), river.id).toBeLessThan(1e-6);
				for (const q of line.slice(1, -1)) {
					expect(detail.lakeAt(q[0], q[1], 6)?.index, river.id).not.toBe(water);
				}
				ends++;
			}
		});
		expect(ends).toBeGreaterThan(10);
	});
});

describe('valleys along the detailed rivers', () => {
	/** Middles of plains stretches, with the unit normal of the detailed line there. */
	const stretches = (from: Place, level: number, least = 1) => {
		const { snapshot, detail, cell } = from;
		const out: { river: DetailRiver; p: Position; normal: Position; half: number }[] = [];
		snapshot.rivers.forEach((river, r) => {
			if (river.distributary || river.order < least) return;
			const line = detail.riverLine(r, level);
			for (let i = 20; i < line.length - 20; i += 37) {
				const p = line[i]!;
				if (onSkeleton(from, p) || !detail.isLand(p[0], p[1], level)) continue;
				if (detail.nearLake(p[0], p[1]) || detail.elevation(p[0], p[1], 0) < 30) continue;
				const a = line[i - 1]!;
				const b = line[i + 1]!;
				const scale = Math.cos((p[1] * Math.PI) / 180);
				const dx = (b[0] - a[0]) * scale;
				const dy = b[1] - a[1];
				const n = Math.hypot(dx, dy);
				out.push({
					river,
					p,
					normal: [-dy / n / scale, dx / n],
					half: valleyHalfWidth(cell, river.order)
				});
			}
		});
		return out;
	};

	it('have the river as their lowest ground', () => {
		const { detail } = region;
		const sections = stretches(region, 6);
		expect(sections.length).toBeGreaterThan(200);
		let lowest = 0;
		for (const { p, normal, half } of sections) {
			const river = detail.elevation(p[0], p[1], 6);
			let least = Infinity;
			for (let k = -4; k <= 4; k++) {
				if (k === 0) continue;
				const d = (k / 10) * half;
				least = Math.min(least, detail.elevation(p[0] + normal[0] * d, p[1] + normal[1] * d, 6));
			}
			if (river <= least) lowest++;
		}
		expect(lowest / sections.length).toBeGreaterThan(0.95);
	});

	it('follow the detailed line where it leaves the stored one', () => {
		const { detail } = continent;
		let moved = 0;
		let lower = 0;
		for (const { river, p } of stretches(continent, 6, 3)) {
			// The nearest place of the stored line.
			let best: Position = p;
			let away = Infinity;
			for (let i = 1; i < river.points.length; i++) {
				const [ax, ay] = river.points[i - 1]!;
				const [bx, by] = river.points[i]!;
				const length = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
				const t = ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / length;
				const q: Position = [ax + (bx - ax) * t, ay + (by - ay) * t];
				if (t < 0 || t > 1 || Math.hypot(q[0] - p[0], q[1] - p[1]) >= away) continue;
				away = Math.hypot(q[0] - p[0], q[1] - p[1]);
				best = q;
			}
			// More than half a floor's half-width, the floor a share of the valley.
			const floor = Math.min(0.45, (river.order - 2) * 0.12);
			if (away > 1 || away < (floor / 2) * valleyHalfWidth(continent.cell, river.order)) continue;
			moved++;
			if (detail.elevation(p[0], p[1], 6) < detail.elevation(best[0], best[1], 6)) lower++;
		}
		expect(moved).toBeGreaterThan(50);
		expect(lower / moved).toBeGreaterThan(0.95);
	});

	it('answer the same from a view gathered for an area, at mouths and at lakes too', () => {
		const { snapshot, detail } = continent;
		const mouth = snapshot.rivers.find((r) => r.tail === 'sea' && r.order >= 3)!;
		const inflow = snapshot.rivers.find((r) => typeof r.tail === 'number')!;
		for (const river of [mouth, inflow]) {
			const [cx, cy] = river.points.at(-1)!;
			const box = { minX: cx - 0.1, maxX: cx + 0.1, minY: cy - 0.1, maxY: cy + 0.1 };
			// A fresh detail, so nothing is shared with the whole one's caches.
			const area = createWorldDetail(snapshot).within(box);
			for (let k = 0; k < 1500; k++) {
				const x = cx + (((k * 0.6180339) % 1) - 0.5) * 0.4;
				const y = cy + (((k * 0.4142135) % 1) - 0.5) * 0.4;
				for (const level of [3, 6, 9]) {
					expect(area.elevation(x, y, level)).toBe(detail.elevation(x, y, level));
				}
			}
		}
	});
});

const centres = function* ({ snapshot }: Place) {
	const { width, height, extent } = rasterSpec(snapshot.height!.grid);
	for (let r = 0; r < height; r++) {
		for (let c = 0; c < width; c++) {
			yield {
				i: r * width + c,
				x: extent.minX + ((c + 0.5) / width) * (extent.maxX - extent.minX),
				y: extent.minY + ((r + 0.5) / height) * (extent.maxY - extent.minY)
			};
		}
	}
};

/** Zero lines of a function around a place, in degrees, on a square lattice of `n` steps. */
const trace = (
	f: (x: number, y: number) => number,
	box: Bounds,
	n: number
): { rings: Position[][]; shores: Position[][] }[] => {
	const values = new Float32Array(n * n);
	for (let j = 0; j < n; j++) {
		for (let i = 0; i < n; i++) {
			values[j * n + i] = f(
				box.minX + ((i + 0.5) / n) * (box.maxX - box.minX),
				box.minY + ((j + 0.5) / n) * (box.maxY - box.minY)
			);
		}
	}
	return traceAreas({ values, width: n, height: n, extent: box, wrapX: false }, 0, 0);
};

/** A lake's cells: their bounds in degrees, and how many. */
const cellsOf = ({ snapshot, cell }: Place, lake: DetailLake) => {
	const { data, grid } = snapshot.lakes!.field;
	const { width, extent } = rasterSpec(grid);
	const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, count: 0 };
	data.forEach((v, i) => {
		if (v !== lake.index + 1) return;
		const x = extent.minX + (i % width) * cell;
		const y = extent.minY + Math.floor(i / width) * cell;
		box.minX = Math.min(box.minX, x);
		box.maxX = Math.max(box.maxX, x + cell);
		box.minY = Math.min(box.minY, y);
		box.maxY = Math.max(box.maxY, y + cell);
		box.count++;
	});
	return box;
};

describe('detailed lakes', () => {
	it('are the stored lakes at level 0', () => {
		const { world, detail } = continent;
		const stored = world.fields.get(FIELD_LAKES)!;
		let wet = 0;
		for (const { i, x, y } of centres(continent)) {
			const lake = detail.lakeAt(x, y, 0);
			expect(lake ? lake.index + 1 : 0).toBe(stored.data[i]);
			if (lake) wet++;
		}
		expect(wet).toBeGreaterThan(50);
	});

	it('keep their cells and their islands at every level', () => {
		const { world, detail } = continent;
		const stored = world.fields.get(FIELD_LAKES)!;
		for (const { i, x, y } of centres(continent)) {
			if (!detail.nearLake(x, y)) continue;
			for (const level of [1, 4, 8]) {
				expect(detail.lakePotential(x, y, level) > 0).toBe(stored.data[i]! > 0);
			}
		}
	});

	it('have a shore that grows finer near the stored one', () => {
		const { snapshot, detail, cell } = continent;
		const lake = snapshot
			.lakes!.list.map((l) => ({ l, n: cellsOf(continent, l).count }))
			.sort((a, b) => a.n - b.n)
			.find(({ n }) => n >= 6)!.l;
		const { minX, maxX, minY, maxY } = cellsOf(continent, lake);
		const { data, grid } = snapshot.lakes!.field;
		const { width, extent } = rasterSpec(grid);
		const box = {
			minX: minX - 1.5 * cell,
			maxX: maxX + 1.5 * cell,
			minY: minY - 1.5 * cell,
			maxY: maxY + 1.5 * cell
		};
		const lakeCell = (x: number, y: number) =>
			data[Math.floor((y - extent.minY) / cell) * width + Math.floor((x - extent.minX) / cell)]! >
			0;
		let before = 0;
		for (const level of [2, 5, 8]) {
			let length = 0;
			for (const { rings } of trace((x, y) => detail.lakePotential(x, y, level), box, 1400)) {
				for (const ring of rings) {
					ring.forEach(([x, y], k) => {
						if (k > 0) length += Math.hypot(x - ring[k - 1]![0], y - ring[k - 1]![1]);
						// Within a cell: a lake cell and a dry one both that near.
						let wet = false;
						let dry = false;
						for (const [dx, dy] of [
							[0, 0],
							[1, 0],
							[-1, 0],
							[0, 1],
							[0, -1]
						] as const) {
							if (lakeCell(x + dx * 0.999 * cell, y + dy * 0.999 * cell)) wet = true;
							else dry = true;
						}
						expect(wet && dry).toBe(true);
					});
				}
			}
			expect(length).toBeGreaterThan(before);
			before = length;
		}
	});

	it('are lower than all the land around, with no step at the shore', () => {
		const { snapshot, detail, cell } = continent;
		let inside = 0;
		let shore = 0;
		for (const lake of snapshot.lakes!.list.slice(0, 8)) {
			// A window of 50 m steps over the shore north of its northernmost cell.
			const { maxY } = cellsOf(continent, lake);
			const { data, grid } = snapshot.lakes!.field;
			const { width, extent } = rasterSpec(grid);
			const row = Math.round((maxY - extent.minY) / cell) - 1;
			const column = data.indexOf(lake.index + 1, row * width) - row * width;
			const x = extent.minX + (column + 0.5) * cell;
			let y = maxY - cell / 2;
			while (detail.lakePotential(x, y, 6) > 0) y += cell / 200;
			const step = 50 / METRES_PER_DEGREE;
			const n = 160;
			const x0 = x - (n / 2) * step;
			const y0 = y + (n / 2) * step;
			const wet: Position[] = [];
			const dry: { p: Position; e: number }[] = [];
			for (let j = 0; j < n; j++) {
				for (let i = 0; i < n; i++) {
					const p: Position = [x0 + i * step, y0 - j * step];
					const at = detail.lakeAt(p[0], p[1], 6);
					if (at?.index === lake.index) {
						inside++;
						expect(detail.elevation(p[0], p[1], 6)).toBeLessThanOrEqual(lake.level - 1);
						// Only the shore's own samples matter to the land beside it.
						if (Math.abs(detail.lakePotential(p[0], p[1], 6)) < 0.1) wet.push(p);
					} else if (!at && detail.isLand(p[0], p[1], 6) && detail.nearLake(p[0], p[1])) {
						dry.push({ p, e: detail.elevation(p[0], p[1], 6) });
					}
				}
			}
			const near = new Set(
				wet.map(([x, y]) => `${Math.floor(x / 0.002)},${Math.floor(y / 0.002)}`)
			);
			for (const { p, e } of dry) {
				const u = Math.floor(p[0] / 0.002);
				const v = Math.floor(p[1] / 0.002);
				let close = false;
				for (let a = -2; a <= 2 && !close; a++) {
					for (let b = -2; b <= 2 && !close; b++) close = near.has(`${u + a},${v + b}`);
				}
				if (!close) continue;
				const scale = Math.cos((p[1] * Math.PI) / 180);
				const within = wet.some(
					([x, y]) => Math.hypot((x - p[0]) * scale, y - p[1]) * METRES_PER_DEGREE <= 200
				);
				if (!within) continue;
				shore++;
				expect(e).toBeGreaterThanOrEqual(lake.level + 1);
			}
		}
		expect(inside).toBeGreaterThan(10_000);
		expect(shore).toBeGreaterThan(1000);
	});

	it('are never at sea', () => {
		const { detail, snapshot, cell } = continent;
		for (const lake of snapshot.lakes!.list) {
			const { minX, maxX, minY, maxY } = cellsOf(continent, lake);
			for (let k = 0; k < 400; k++) {
				const x = minX - cell + ((k * 0.6180339) % 1) * (maxX - minX + 2 * cell);
				const y = minY - cell + ((k * 0.4142135) % 1) * (maxY - minY + 2 * cell);
				for (const level of [2, 7]) {
					if (detail.lakeAt(x, y, level)) expect(detail.isLand(x, y, level)).toBe(true);
				}
			}
		}
	});
});

describe('detailed sea ice', () => {
	it('is the stored ice at level 0', () => {
		const { world, snapshot, detail } = icy;
		const biomes = world.fields.get(FIELD_BIOME)!;
		const height = world.fields.get(FIELD_HEIGHT)!;
		expect(world.graphs.get(GRAPH_BIOME_MAP)!.hasNode('bm_seaIce')).toBe(true);
		expect(detail.icy).toBe(true);
		const cover = snapshot.seaIce!;
		let ice = 0;
		let agree = 0;
		let water = 0;
		for (const { i, x, y } of centres(icy)) {
			if (height.data[i]! > 0) {
				expect(detail.seaIce(x, y, 0)).toBeLessThanOrEqual(0);
				continue;
			}
			water++;
			const frozen = detail.seaIce(x, y, 0) > 0;
			// The stage traces its outline from this very cover.
			expect(frozen).toBe(cover.data[i]! > 0);
			if (frozen) ice++;
			if (frozen === (biomes.data[i] === BIOME_INDEX.seaIce)) agree++;
		}
		expect(ice).toBeGreaterThan(100);
		expect(agree / water).toBeGreaterThan(0.99);
	});

	it('is never on detailed land', () => {
		const { detail, snapshot } = icy;
		const { minX, maxX, minY, maxY } = snapshot.extent;
		let frozen = 0;
		for (let k = 0; k < 60_000; k++) {
			const x = minX + ((k * 0.6180339) % 1) * (maxX - minX);
			const y = minY + ((k * 0.4142135) % 1) * (maxY - minY);
			for (const level of [3, 8]) {
				if (detail.seaIce(x, y, level) <= 0) continue;
				frozen++;
				expect(detail.isLand(x, y, level)).toBe(false);
			}
		}
		expect(frozen).toBeGreaterThan(1000);
	});

	it('is absent from a world without any', () => {
		expect(region.snapshot.seaIce === undefined).toBe(!region.detail.icy);
		if (!region.detail.icy) expect(region.detail.seaIce(0, 30, 5)).toBe(-1);
	});
});

it('water detail is the same from a second model of the same world', () => {
	const { snapshot, detail } = region;
	const copy = createWorldDetail(structuredClone(snapshot));
	snapshot.rivers.forEach((_river, r) => {
		expect(copy.riverLine(r, 4)).toEqual(detail.riverLine(r, 4));
	});
	const { minX, maxX, minY, maxY } = snapshot.extent;
	for (let k = 0; k < 2000; k++) {
		const x = minX + ((k * 0.6180339) % 1) * (maxX - minX);
		const y = minY + ((k * 0.4142135) % 1) * (maxY - minY);
		expect(copy.elevation(x, y, 5)).toBe(detail.elevation(x, y, 5));
		expect(copy.lakePotential(x, y, 5)).toBe(detail.lakePotential(x, y, 5));
	}
});
