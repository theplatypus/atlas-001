import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_LAND_MASK,
	ARTIFACT_PLATES,
	ARTIFACT_REGIONS,
	GRAPH_PLATES,
	GRAPH_REGIONS
} from '../../model/types.js';
import type { ReadonlyWorld } from '../../model/types.js';
import type { Position } from '../../geometry/geometry.js';
import type { RegionAttributes, RegionEdgeAttributes } from './regions.js';
import { regionOrder } from '../regionRaster.js';
import { hashString } from '../rng.js';
import type { Rng } from '../rng.js';
import { hypot } from '../../geometry/hypot.js';
import { unitVector } from '../../geometry/sphericalVoronoi.js';
import type { Vector } from '../../geometry/sphericalVoronoi.js';

const STEP_ID = 'plates';

export interface PlatesParams extends Record<string, unknown> {
	/** How many plates the regions are grouped into. */
	plateCount: number;
	/**
	 * How strongly plate boundaries prefer to run along coasts, from 0 to 1.
	 *
	 * At 0 plates ignore land and sea, so boundaries cut through continents and
	 * collisions raise ranges inland. Higher values keep continents whole and
	 * put more boundaries at the shore, where they raise coastal ranges and
	 * dig trenches offshore.
	 */
	coastAffinity: number;
}

export interface PlateAttributes {
	kind: 'continental' | 'oceanic';
	/** The region the plate grew from; also what its id is derived from. */
	seedRegion: string;
	regionCount: number;
	/** Area on the sphere, in square degrees of arc. */
	surfaceArea: number;
	/** Share of that area that is land. */
	landShare: number;
	centroid: Position;
	/**
	 * The plate's rotation pole on the sphere and its rate, in degrees per
	 * million years. Every plate moves as a rotation about such a pole, which
	 * is why a plate's speed varies across it.
	 */
	pole: Position;
	rotationRate: number;
	/** Speed and heading at the centroid: cm per year, degrees clockwise from north. */
	speed: number;
	heading: number;
	/**
	 * Density rank, 0 to 1. Where two oceanic plates meet head on, the denser
	 * one sinks under the other.
	 */
	density: number;
	/** Set when the motion was set by hand rather than drawn at random. */
	motionEdited?: boolean;
}

/** Speeds plates are drawn from, in cm per year: the range of plates on Earth. */
const MIN_SPEED = 2;
const MAX_SPEED = 10;
/** Fastest a plate may be set to by hand, cm per year. */
export const MAX_PLATE_SPEED = 20;

/**
 * Plate tectonics, part one: which plates there are and how they move.
 *
 * Regions are grouped into plates by growing each plate outwards from a seed
 * region across the adjacency graph, at its own pace, so plates come out in
 * different sizes with irregular outlines that follow region borders. Each
 * plate is given a rotation about a pole on the sphere, which is how plates
 * actually move.
 *
 * What happens where plates meet is the `tectonics` stage's business. Kept
 * apart so a plate's motion can be edited by hand - an edit replayed onto
 * this stage's output, like any other - and only the consequences recomputed.
 */
export const platesStep: GenerationStep<PlatesParams> = {
	id: STEP_ID,
	label: 'Plates',
	description: 'Groups regions into tectonic plates and sets each one moving.',
	inputs: [ARTIFACT_REGIONS, ARTIFACT_LAND_MASK],
	outputs: [ARTIFACT_PLATES],
	contents: {
		[ARTIFACT_PLATES]: { graphs: [GRAPH_PLATES] }
	},

	defaultParams: {
		plateCount: 6,
		coastAffinity: 0.5
	},

	paramSpecs: [
		{
			key: 'plateCount',
			label: 'Plates',
			summary: 'Plates the regions are grouped into; more give more ranges, trenches and rifts.',
			kind: 'number',
			min: 2,
			max: 60,
			step: 1
		},
		{
			key: 'coastAffinity',
			label: 'Coast affinity',
			summary: 'How strongly plate boundaries follow coasts rather than splitting continents.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		}
	],

	run(world, params, context): WorldPatch {
		const regions = world.graphs.get(GRAPH_REGIONS);
		if (!regions || regions.order === 0) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_PLATES }],
				counts: { plates: 0 }
			};
		}

		const order = regionOrder(regions);
		const indexOf = new Map(order.map((id, index) => [id, index]));
		const attributes = order.map(
			(id) => regions.getNodeAttributes(id) as unknown as RegionAttributes
		);
		const continental = attributes.map((a) => a.land === true);

		const count = Math.max(1, Math.min(Math.round(params.plateCount), order.length));
		const random = context.rng.forStep(STEP_ID);
		const seeds = pickSeeds(order, attributes, count, random);
		const plateOf = growPlates(
			regions,
			order,
			indexOf,
			continental,
			seeds,
			params.coastAffinity,
			random
		);
		const plates = seeds.map((seed, p) =>
			describePlate(p, seed, order, attributes, plateOf, random)
		);
		const plateIds = plates.map((plate) => plateIdFor(plate.seedRegion));

		const graph = new Graph({ type: 'undirected' });
		plates.forEach((plate, p) => graph.addNode(plateIds[p]!, plate));
		const graphChanges: GraphPatch[] = [
			{ kind: 'replaceGraph', graphId: GRAPH_PLATES, graph: graph.export() }
		];
		order.forEach((regionId, index) => {
			graphChanges.push({
				kind: 'setNodeAttributes',
				graphId: GRAPH_REGIONS,
				nodeId: regionId,
				attributes: { plate: plateIds[plateOf[index]!] }
			});
		});
		const continentalPlates = plates.filter((p) => p.kind === 'continental').length;
		return {
			graphChanges,
			counts: { plates: plates.length, continental: continentalPlates },
			notes: [`${plates.length} plates, ${continentalPlates} continental`]
		};
	}
};

/** A plate is named after the region it grew from, so it keeps its id while that does. */
export function plateIdFor(seedRegion: string): string {
	return `pl_${seedRegion.replace(/^rg_/, '')}`;
}

/**
 * Sets a plate moving at `speed` cm per year towards `heading` degrees, as
 * measured at its centroid.
 *
 * The rotation that does that with no spin about the centroid has its pole a
 * quarter turn away, square to the motion: the pole is the centroid crossed
 * with the direction of travel. Returns the attributes to merge.
 */
export function plateMotion(
	plate: PlateAttributes,
	speed: number,
	heading: number
): Pick<PlateAttributes, 'pole' | 'rotationRate' | 'speed' | 'heading'> {
	const toRad = Math.PI / 180;
	const clampedSpeed = Math.min(Math.max(speed, 0), MAX_PLATE_SPEED);
	const bearing = (((heading % 360) + 360) % 360) * toRad;
	const [lon, lat] = plate.centroid;
	const phi = lat * toRad;
	const lambda = lon * toRad;
	const p = [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
	const east = [-Math.sin(lambda), Math.cos(lambda), 0];
	const north = [
		-Math.sin(phi) * Math.cos(lambda),
		-Math.sin(phi) * Math.sin(lambda),
		Math.cos(phi)
	];
	const d = [0, 1, 2].map((k) => Math.sin(bearing) * east[k]! + Math.cos(bearing) * north[k]!);
	const k = [
		p[1]! * d[2]! - p[2]! * d[1]!,
		p[2]! * d[0]! - p[0]! * d[2]!,
		p[0]! * d[1]! - p[1]! * d[0]!
	];
	const pole: Position = [
		round(Math.atan2(k[1]!, k[0]!) / toRad, 4),
		round(Math.asin(Math.max(-1, Math.min(1, k[2]!))) / toRad, 4)
	];
	// The centroid is a quarter turn from the pole, so its speed is the rate itself.
	const rotationRate = ((clampedSpeed / CM_PER_RADIAN) * 1e6) / toRad;
	return {
		pole,
		rotationRate: round(rotationRate, 6),
		speed: round(clampedSpeed, 2),
		heading: round(((((heading % 360) + 360) % 360) * 10) / 10, 1)
	};
}

/** Earth's radius in cm, to turn a rotation into a speed. */
const CM_PER_RADIAN = 6.371e8;

/**
 * Velocity of a plate at a point, east and north, in cm per year.
 *
 * A rigid plate on a sphere moves as a rotation about a pole, so its velocity
 * is the cross product of the rotation with the position.
 */
export function plateVelocity(plate: PlateAttributes, lon: number, lat: number): [number, number] {
	const toRad = Math.PI / 180;
	const [plon, plat] = plate.pole;
	const kx = Math.cos(plat * toRad) * Math.cos(plon * toRad);
	const ky = Math.cos(plat * toRad) * Math.sin(plon * toRad);
	const kz = Math.sin(plat * toRad);
	const phi = lat * toRad;
	const lambda = lon * toRad;
	const px = Math.cos(phi) * Math.cos(lambda);
	const py = Math.cos(phi) * Math.sin(lambda);
	const pz = Math.sin(phi);
	// Degrees per million years to radians per year.
	const omega = (plate.rotationRate * toRad) / 1e6;
	const vx = omega * (ky * pz - kz * py) * CM_PER_RADIAN;
	const vy = omega * (kz * px - kx * pz) * CM_PER_RADIAN;
	const vz = omega * (kx * py - ky * px) * CM_PER_RADIAN;
	const east = -Math.sin(lambda) * vx + Math.cos(lambda) * vy;
	const north =
		-Math.sin(phi) * Math.cos(lambda) * vx -
		Math.sin(phi) * Math.sin(lambda) * vy +
		Math.cos(phi) * vz;
	return [east, north];
}

/** The same at a direction from the planet's middle, as a vector along the ground. */
export function plateVelocityAt(plate: PlateAttributes, [px, py, pz]: Vector): Vector {
	const [kx, ky, kz] = unitVector(...plate.pole);
	const speed = ((plate.rotationRate * Math.PI) / 180 / 1e6) * CM_PER_RADIAN;
	return [speed * (ky * pz - kz * py), speed * (kz * px - kx * pz), speed * (kx * py - ky * px)];
}

/**
 * Where a point ends up when turned `angle` degrees about `pole`, right-handed
 * (Rodrigues' rotation), as longitude in -180..180 and latitude.
 *
 * Turning a point about its plate's pole by `rotationRate * t` is where the
 * plate carries it in `t` million years: at angle 0 it moves along
 * `plateVelocity`, and it stays on the small circle about the pole.
 */
export function rotateAboutPole(pole: Position, angle: number, lon: number, lat: number): Position {
	const toRad = Math.PI / 180;
	const [plon, plat] = pole;
	const kx = Math.cos(plat * toRad) * Math.cos(plon * toRad);
	const ky = Math.cos(plat * toRad) * Math.sin(plon * toRad);
	const kz = Math.sin(plat * toRad);
	const px = Math.cos(lat * toRad) * Math.cos(lon * toRad);
	const py = Math.cos(lat * toRad) * Math.sin(lon * toRad);
	const pz = Math.sin(lat * toRad);
	const c = Math.cos(angle * toRad);
	const s = Math.sin(angle * toRad);
	const dot = kx * px + ky * py + kz * pz;
	const cx = ky * pz - kz * py;
	const cy = kz * px - kx * pz;
	const cz = kx * py - ky * px;
	const rx = px * c + cx * s + kx * dot * (1 - c);
	const ry = py * c + cy * s + ky * dot * (1 - c);
	const rz = pz * c + cz * s + kz * dot * (1 - c);
	return [Math.atan2(ry, rx) / toRad, Math.asin(Math.max(-1, Math.min(1, rz))) / toRad];
}

/**
 * One seed region per plate, spread out: candidates are taken in a shuffled
 * order and passed over while they sit too close to a seed already taken.
 */
export function pickSeeds(
	order: string[],
	attributes: RegionAttributes[],
	count: number,
	random: Rng
): number[] {
	const shuffled = order.map((_id, index) => index);
	for (let i = shuffled.length - 1; i > 0; i--) {
		const j = random.int(i + 1);
		[shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
	}
	let total = 0;
	for (const a of attributes) total += a.surfaceArea;
	const apart = 0.6 * Math.sqrt(total / count);
	const seeds: number[] = [];
	for (const candidate of shuffled) {
		if (seeds.length === count) break;
		const [x, y] = attributes[candidate]!.site;
		const crowded = seeds.some((s) => {
			const [sx, sy] = attributes[s]!.site;
			return arc(x, y, sx, sy) < apart;
		});
		if (!crowded) seeds.push(candidate);
	}
	for (const candidate of shuffled) {
		if (seeds.length === count) break;
		if (!seeds.includes(candidate)) seeds.push(candidate);
	}
	return seeds;
}

/**
 * Grows every plate from its seed at once, cheapest region first.
 *
 * Each plate grows at its own pace, so some end up large and some small, and
 * each step costs a little more or less at random, so outlines wander.
 * Crossing a coast costs extra by `coastAffinity`, which keeps continents on
 * one plate and puts boundaries at the shore.
 *
 * The cost of crossing each edge is jittered by a hash of the edge. `salt`
 * is mixed into that hash, so another growth (the older plates, say) wanders
 * along other paths; without it the hash, and today's plates, are unchanged.
 */
export function growPlates(
	regions: NonNullable<ReturnType<ReadonlyWorld['graphs']['get']>>,
	order: string[],
	indexOf: Map<string, number>,
	continental: boolean[],
	seeds: number[],
	coastAffinity: number,
	random: Rng,
	salt = ''
): Int32Array {
	const plateOf = new Int32Array(order.length).fill(-1);
	const pace = seeds.map(() => random.range(0.6, 1.6));
	const heap = new MinHeap();
	seeds.forEach((seed, plate) => heap.push(0, seed, plate));
	const crossing = 1 + 3 * Math.max(0, coastAffinity);
	while (heap.size > 0) {
		const { cost, region, plate } = heap.pop()!;
		if (plateOf[region] !== -1) continue;
		plateOf[region] = plate;
		regions.forEachEdge(order[region]!, (edge, raw, a, b) => {
			const next = indexOf.get(a === order[region] ? b : a)!;
			if (plateOf[next] !== -1) return;
			const jitter = 0.6 + 0.8 * (hashString(salt ? `${salt}|${edge}` : edge)[0]! / 0x100000000);
			const coast = continental[next] !== continental[region] ? crossing : 1;
			const length = (raw as RegionEdgeAttributes).length;
			heap.push(cost + (length * jitter * coast) / pace[plate]!, next, plate);
		});
	}
	// Regions with no path to any seed join the first plate.
	for (let i = 0; i < plateOf.length; i++) if (plateOf[i] === -1) plateOf[i] = 0;
	return plateOf;
}

function describePlate(
	p: number,
	seed: number,
	order: string[],
	attributes: RegionAttributes[],
	plateOf: Int32Array,
	random: Rng
): PlateAttributes {
	let area = 0;
	let land = 0;
	let regionCount = 0;
	let sx = 0;
	let sy = 0;
	let sz = 0;
	const toRad = Math.PI / 180;
	for (let i = 0; i < order.length; i++) {
		if (plateOf[i] !== p) continue;
		const a = attributes[i]!;
		regionCount += 1;
		area += a.surfaceArea;
		if (a.land) land += a.surfaceArea;
		// Centroid on the sphere, so a plate across the antimeridian is not
		// placed on the far side of the world.
		const [x, y] = a.site;
		sx += a.surfaceArea * Math.cos(y * toRad) * Math.cos(x * toRad);
		sy += a.surfaceArea * Math.cos(y * toRad) * Math.sin(x * toRad);
		sz += a.surfaceArea * Math.sin(y * toRad);
	}
	const centroid: Position = [
		round(Math.atan2(sy, sx) / toRad, 4),
		round(Math.atan2(sz, hypot(sx, sy)) / toRad, 4)
	];
	const landShare = area > 0 ? land / area : 0;

	// A pole anywhere on the sphere, and a rate that gives the centroid a speed
	// in Earth's range. A pole right under the plate would only spin it, so
	// the rate is computed from the distance to it, with a floor.
	const pole: Position = [
		round(random.range(-180, 180), 4),
		round(Math.asin(random.range(-1, 1)) / toRad, 4)
	];
	const speedTarget = random.range(MIN_SPEED, MAX_SPEED);
	const angle = arc(centroid[0], centroid[1], pole[0], pole[1]) * toRad;
	const rotationRate =
		((speedTarget / Math.max(Math.sin(angle), 0.3) / CM_PER_RADIAN) * 1e6) / toRad;
	const plate: PlateAttributes = {
		kind: landShare >= 0.35 ? 'continental' : 'oceanic',
		seedRegion: order[seed]!,
		regionCount,
		surfaceArea: round(area, 3),
		landShare: round(landShare, 4),
		centroid,
		pole,
		rotationRate: round(rotationRate, 6),
		speed: 0,
		heading: 0,
		density: round(random.next(), 6)
	};
	const [east, north] = plateVelocity(plate, centroid[0], centroid[1]);
	plate.speed = round(hypot(east, north), 2);
	plate.heading = round((Math.atan2(east, north) / toRad + 360) % 360, 1);
	return plate;
}

export function arc(ax: number, ay: number, bx: number, by: number): number {
	const toRad = Math.PI / 180;
	const h =
		Math.sin(((by - ay) * toRad) / 2) ** 2 +
		Math.cos(ay * toRad) * Math.cos(by * toRad) * Math.sin(((bx - ax) * toRad) / 2) ** 2;
	return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / toRad;
}

export function round(value: number, decimals: number): number {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
}

/** Binary min-heap of (cost, region, plate), ties broken by region then plate. */
class MinHeap {
	private items: { cost: number; region: number; plate: number }[] = [];
	get size(): number {
		return this.items.length;
	}
	push(cost: number, region: number, plate: number): void {
		const items = this.items;
		items.push({ cost, region, plate });
		let i = items.length - 1;
		while (i > 0) {
			const parent = (i - 1) >> 1;
			if (!less(items[i]!, items[parent]!)) break;
			[items[i], items[parent]] = [items[parent]!, items[i]!];
			i = parent;
		}
	}
	pop(): { cost: number; region: number; plate: number } | undefined {
		const items = this.items;
		const top = items[0];
		const last = items.pop();
		if (items.length > 0 && last) {
			items[0] = last;
			let i = 0;
			for (;;) {
				const l = 2 * i + 1;
				const r = l + 1;
				let smallest = i;
				if (l < items.length && less(items[l]!, items[smallest]!)) smallest = l;
				if (r < items.length && less(items[r]!, items[smallest]!)) smallest = r;
				if (smallest === i) break;
				[items[i], items[smallest]] = [items[smallest]!, items[i]!];
				i = smallest;
			}
		}
		return top;
	}
}

function less(
	a: { cost: number; region: number; plate: number },
	b: { cost: number; region: number; plate: number }
): boolean {
	if (a.cost !== b.cost) return a.cost < b.cost;
	if (a.region !== b.region) return a.region < b.region;
	return a.plate < b.plate;
}
