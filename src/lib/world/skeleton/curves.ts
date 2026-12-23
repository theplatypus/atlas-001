import type Graph from 'graphology';
import { hashString } from '../generation/rng.js';
import { graphMemo } from '../model/graphMemo.js';

/**
 * The stored skeleton as plain arrays, to send to a worker: each valley's
 * anchors from its mouth up to its head, each ridge's anchors in order.
 */
export interface SkeletonCurves {
	/** The finest distance between the points the skeleton was made on, km. */
	spacingKm: number;
	valleys: CurveSet & {
		area: Float32Array;
		glacial: Float32Array;
		/** Strahler order of each valley. */
		order: Int32Array;
	};
	ridges: CurveSet;
}

export interface CurveSet {
	/** Curve `c` holds anchors `offsets[c]` to `offsets[c + 1] - 1`. */
	offsets: Int32Array;
	x: Float64Array;
	y: Float64Array;
	z: Float32Array;
	/** A seed word per curve, from its id: a curve keeps its look when others change. */
	salt: Int32Array;
	/**
	 * Each curve's valley or ridge id, where the curves came from stored
	 * graphs. A ridge whose links were shared comes in several curves.
	 */
	ids?: string[];
}

interface ValleyNode {
	x: number;
	y: number;
	z: number;
	area?: number;
	glacial?: number;
	order?: number;
}

/**
 * The curves of the stored skeleton graphs, in the order of their ids; with
 * no ridge graph, the valleys alone.
 */
export function skeletonCurves(valleys: Graph, ridges?: Graph): SkeletonCurves {
	const spacingKm = Number(valleys.getAttribute('spacingKm')) || 4.5;
	// Height, flow and rivers each read the same graphs: they are walked
	// once, and each caller gets its own copy, free to send to a worker.
	const v = keptValleys(valleys);
	return {
		spacingKm,
		valleys: {
			...copySet(v),
			area: v.area.slice(),
			glacial: v.glacial.slice(),
			order: v.order.slice()
		},
		ridges: ridges ? copySet(keptRidges(ridges)) : emptySet(0, 0)
	};
}

const keptValleys = graphMemo(valleyCurves);
const keptRidges = graphMemo(ridgeCurves);

function copySet(set: CurveSet): CurveSet {
	return {
		offsets: set.offsets.slice(),
		x: set.x.slice(),
		y: set.y.slice(),
		z: set.z.slice(),
		salt: set.salt.slice(),
		...(set.ids ? { ids: set.ids.slice() } : {})
	};
}

function valleyCurves(graph: Graph): SkeletonCurves['valleys'] {
	// Per valley: the anchors it leaves downstream from, and where to.
	const members = new Map<string, { nodes: string[]; next: Map<string, string> }>();
	graph.forEachEdge((_edge, attributes, source, target) => {
		const id = String(attributes.valleyId);
		let valley = members.get(id);
		if (!valley) members.set(id, (valley = { nodes: [], next: new Map() }));
		valley.nodes.push(source);
		valley.next.set(source, target);
	});
	const chains: { id: string; nodes: string[] }[] = [];
	for (const id of [...members.keys()].sort()) {
		const { nodes, next } = members.get(id)!;
		const reached = new Set(next.values());
		const visited = new Set<string>();
		for (const node of nodes) {
			if (reached.has(node)) continue;
			// A head: walk down to the mouth.
			const chain = [node];
			let current = node;
			while (!visited.has(current)) {
				visited.add(current);
				const down = next.get(current);
				if (down === undefined) break;
				chain.push(down);
				current = down;
			}
			if (chain.length >= 2) chains.push({ id, nodes: chain.reverse() });
		}
	}
	let total = 0;
	for (const chain of chains) total += chain.nodes.length;
	const set = emptySet(chains.length, total);
	const area = new Float32Array(total);
	const glacial = new Float32Array(total);
	const order = new Int32Array(chains.length);
	let k = 0;
	chains.forEach((chain, c) => {
		set.offsets[c] = k;
		set.salt[c] = hashString(chain.id)[0] | 0;
		const stem = graph.getNodeAttributes(chain.nodes[1]!) as ValleyNode;
		order[c] = Math.max(1, stem.order ?? 1);
		for (const node of chain.nodes) {
			const a = graph.getNodeAttributes(node) as ValleyNode;
			set.x[k] = a.x;
			set.y[k] = a.y;
			set.z[k] = a.z;
			area[k] = a.area ?? 0;
			glacial[k] = a.glacial ?? 0;
			k++;
		}
	});
	set.offsets[chains.length] = k;
	return { ...set, area, glacial, order, ids: chains.map((chain) => chain.id) };
}

function ridgeCurves(graph: Graph): CurveSet {
	const members = new Map<string, string[]>();
	graph.forEachEdge((_edge, attributes, source, target) => {
		const id = String(attributes.ridgeId);
		const list = members.get(id);
		if (list) list.push(source, target);
		else members.set(id, [source, target]);
	});
	const chains: { id: string; nodes: string[] }[] = [];
	for (const id of [...members.keys()].sort()) {
		// A ridge is a path; one whose links were shared may come in pieces.
		const ends = members.get(id)!;
		const links = ends.length / 2;
		const place = new Map<string, number>();
		const names: string[] = [];
		// Per anchor, its links in order: the anchor across and the link's number, in turn.
		const adjacent: number[][] = [];
		const placeOf = (name: string): number => {
			let at = place.get(name);
			if (at === undefined) {
				at = names.length;
				place.set(name, at);
				names.push(name);
				adjacent.push([]);
			}
			return at;
		};
		for (let l = 0; l < links; l++) {
			const a = placeOf(ends[2 * l]!);
			const b = placeOf(ends[2 * l + 1]!);
			adjacent[a]!.push(b, l);
			adjacent[b]!.push(a, l);
		}
		const used = new Uint8Array(links);
		let left = links;
		const walk = (start: number) => {
			const from = adjacent[start]!;
			for (let s = 0; s < from.length; s += 2) {
				if (used[from[s + 1]!]) continue;
				let current = from[s]!;
				used[from[s + 1]!] = 1;
				left--;
				const nodes = [names[start]!, names[current]!];
				for (;;) {
					const on = adjacent[current]!;
					if (on.length !== 4) break;
					const slot = !used[on[1]!] ? 0 : !used[on[3]!] ? 2 : -1;
					if (slot < 0) break;
					used[on[slot + 1]!] = 1;
					left--;
					current = on[slot]!;
					nodes.push(names[current]!);
				}
				chains.push({ id, nodes });
			}
		};
		for (const end of names.filter((_, n) => adjacent[n]!.length !== 4).sort())
			walk(place.get(end)!);
		// Loops have no end: start anywhere.
		if (left > 0) for (const node of [...names].sort()) walk(place.get(node)!);
	}
	let total = 0;
	for (const chain of chains) total += chain.nodes.length;
	const set = emptySet(chains.length, total);
	let k = 0;
	chains.forEach((chain, c) => {
		set.offsets[c] = k;
		set.salt[c] = hashString(chain.id)[0] ^ c;
		for (const node of chain.nodes) {
			const a = graph.getNodeAttributes(node) as ValleyNode;
			set.x[k] = a.x;
			set.y[k] = a.y;
			set.z[k] = a.z;
			k++;
		}
	});
	set.offsets[chains.length] = k;
	return { ...set, ids: chains.map((chain) => chain.id) };
}

/**
 * Only the valleys `keep` and the ridges `ridges`, in that order: what needs
 * no more than those curves' lines, prepared for a fraction of the work.
 * Each keeps its salt, so its line is the one the whole skeleton draws.
 */
export function valleySubset(
	curves: SkeletonCurves,
	keep: readonly number[],
	ridges: readonly number[] = []
): SkeletonCurves {
	const v = curves.valleys;
	let total = 0;
	for (const c of keep) total += v.offsets[c + 1]! - v.offsets[c]!;
	const set = emptySet(keep.length, total);
	const area = new Float32Array(total);
	const glacial = new Float32Array(total);
	const order = new Int32Array(keep.length);
	let k = 0;
	keep.forEach((c, i) => {
		set.offsets[i] = k;
		set.salt[i] = v.salt[c]!;
		order[i] = v.order[c]!;
		for (let a = v.offsets[c]!; a < v.offsets[c + 1]!; a++, k++) {
			set.x[k] = v.x[a]!;
			set.y[k] = v.y[a]!;
			set.z[k] = v.z[a]!;
			area[k] = v.area[a]!;
			glacial[k] = v.glacial[a]!;
		}
	});
	set.offsets[keep.length] = k;
	return {
		spacingKm: curves.spacingKm,
		valleys: {
			...set,
			area,
			glacial,
			order,
			...(v.ids ? { ids: keep.map((c) => v.ids![c]!) } : {})
		},
		ridges: ridgeSubset(curves.ridges, ridges)
	};
}

function ridgeSubset(r: CurveSet, keep: readonly number[]): CurveSet {
	let total = 0;
	for (const c of keep) total += r.offsets[c + 1]! - r.offsets[c]!;
	const set = emptySet(keep.length, total);
	let k = 0;
	keep.forEach((c, i) => {
		set.offsets[i] = k;
		set.salt[i] = r.salt[c]!;
		for (let a = r.offsets[c]!; a < r.offsets[c + 1]!; a++, k++) {
			set.x[k] = r.x[a]!;
			set.y[k] = r.y[a]!;
			set.z[k] = r.z[a]!;
		}
	});
	set.offsets[keep.length] = k;
	return r.ids ? { ...set, ids: keep.map((c) => r.ids![c]!) } : set;
}

function emptySet(curves: number, anchors: number): CurveSet {
	return {
		offsets: new Int32Array(curves + 1),
		x: new Float64Array(anchors),
		y: new Float64Array(anchors),
		z: new Float32Array(anchors),
		salt: new Int32Array(curves)
	};
}

/** The buffers of a set of curves, to transfer to a worker. */
export function curveTransfers(curves: SkeletonCurves): ArrayBuffer[] {
	const { valleys, ridges } = curves;
	return [
		valleys.offsets,
		valleys.x,
		valleys.y,
		valleys.z,
		valleys.salt,
		valleys.area,
		valleys.glacial,
		valleys.order,
		ridges.offsets,
		ridges.x,
		ridges.y,
		ridges.z,
		ridges.salt
	].map((array) => array.buffer as ArrayBuffer);
}
