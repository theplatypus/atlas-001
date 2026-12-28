import type Graph from 'graphology';
import type { ReadonlyWorld } from '../model/types.js';
import { GRAPH_SKELETON_RIDGES, GRAPH_SKELETON_VALLEYS } from '../model/types.js';
import { onCubeSphere } from '../model/planetGrid.js';
import { groundKm, offsetKm } from './graph.js';

/** What the inspector shows of a valley. */
export interface ValleyFacts {
	id: string;
	/** Strahler order. */
	order: number;
	/** Along its anchors, mouth to head, km. */
	lengthKm: number;
	/** Drained at its lowest anchor, km². */
	areaKm2: number;
	/** Bed elevation where it ends, at the anchor it flows into, and at its head, m. */
	mouthZ: number;
	headZ: number;
	/** The most ice that ran in it, 0 to 1. */
	glacial: number;
	/** The valley it flows into; undefined where it leaves the skeleton. */
	joins?: string;
	/** Valleys flowing into it, and all those upstream of it, which go with it. */
	tributaries: number;
	upstream: number;
	/** Some anchor of it was moved by hand. */
	moved: boolean;
}

/** What the inspector shows of a ridge. */
export interface RidgeFacts {
	id: string;
	lengthKm: number;
	highestZ: number;
	lowestZ: number;
	moved: boolean;
}

/** How long a link between two anchors is on the ground, km. */
type Measure = (graph: Graph, source: string, target: string) => number;

const ends = (graph: Graph, source: string, target: string) =>
	[
		graph.getNodeAttribute(source, 'x') as number,
		graph.getNodeAttribute(source, 'y') as number,
		graph.getNodeAttribute(target, 'x') as number,
		graph.getNodeAttribute(target, 'y') as number
	] as const;
const onGround: Measure = (...link) => groundKm(...ends(...link));
const onMap: Measure = (...link) => Math.hypot(...offsetKm(...ends(...link)));
const measureOf = (world: ReadonlyWorld): Measure =>
	onCubeSphere(world.metadata.extent) ? onGround : onMap;

/** A stored valley's facts, or undefined when the skeleton has no such valley. */
export function valleyFacts(world: ReadonlyWorld, valleyId: string): ValleyFacts | undefined {
	const graph = world.graphs.get(GRAPH_SKELETON_VALLEYS);
	if (!graph) return undefined;
	const measure = measureOf(world);
	const anchors = new Set<string>();
	let lengthKm = 0;
	graph.forEachEdge((_edge, attributes, source, target) => {
		if (attributes.valleyId !== valleyId) return;
		anchors.add(source);
		lengthKm += measure(graph, source, target);
	});
	if (anchors.size === 0) return undefined;
	let lowest = '';
	let mouth = '';
	let head = '';
	let glacial = 0;
	let moved = false;
	const tributaries = new Set<string>();
	for (const anchor of anchors) {
		const target = graph.outNeighbors(anchor)[0]!;
		if (!anchors.has(target)) {
			lowest = anchor;
			mouth = target;
		}
		let upstreamHere = false;
		graph.forEachInEdge(anchor, (_edge, attributes) => {
			if (attributes.valleyId === valleyId) upstreamHere = true;
			else tributaries.add(attributes.valleyId as string);
		});
		if (!upstreamHere) head = anchor;
		glacial = Math.max(glacial, Number(graph.getNodeAttribute(anchor, 'glacial')) || 0);
		if (graph.getNodeAttribute(anchor, 'moved') === true) moved = true;
	}
	let joins: string | undefined;
	graph.forEachOutEdge(mouth, (_edge, attributes) => {
		joins = attributes.valleyId as string;
	});
	// Everything upstream of its anchors, which a removal takes with it.
	const above = new Set(anchors);
	const stack = [...anchors];
	while (stack.length > 0) {
		graph.forEachInNeighbor(stack.pop()!, (node) => {
			if (above.has(node)) return;
			above.add(node);
			stack.push(node);
		});
	}
	const upstream = new Set<string>();
	for (const node of above) {
		graph.forEachOutEdge(node, (_edge, attributes) => {
			if (attributes.valleyId !== valleyId) upstream.add(attributes.valleyId as string);
		});
	}
	return {
		id: valleyId,
		order: Number(graph.getNodeAttribute(lowest, 'order')) || 1,
		lengthKm,
		areaKm2: Number(graph.getNodeAttribute(lowest, 'area')) || 0,
		mouthZ: Number(graph.getNodeAttribute(mouth, 'z')),
		headZ: Number(graph.getNodeAttribute(head, 'z')),
		glacial,
		...(joins ? { joins } : {}),
		tributaries: tributaries.size,
		upstream: upstream.size,
		moved
	};
}

/** A stored ridge's facts, or undefined when the skeleton has no such ridge. */
export function ridgeFacts(world: ReadonlyWorld, ridgeId: string): RidgeFacts | undefined {
	const graph = world.graphs.get(GRAPH_SKELETON_RIDGES);
	if (!graph) return undefined;
	const measure = measureOf(world);
	const anchors = new Set<string>();
	let lengthKm = 0;
	graph.forEachEdge((_edge, attributes, source, target) => {
		if (attributes.ridgeId !== ridgeId) return;
		anchors.add(source);
		anchors.add(target);
		lengthKm += measure(graph, source, target);
	});
	if (anchors.size === 0) return undefined;
	let highestZ = -Infinity;
	let lowestZ = Infinity;
	let moved = false;
	for (const anchor of anchors) {
		const z = Number(graph.getNodeAttribute(anchor, 'z'));
		highestZ = Math.max(highestZ, z);
		lowestZ = Math.min(lowestZ, z);
		if (graph.getNodeAttribute(anchor, 'moved') === true) moved = true;
	}
	return { id: ridgeId, lengthKm, highestZ, lowestZ, moved };
}

/** The valley an anchor's handle stands for: the one leaving it downstream, or at an outlet the biggest flowing in. */
export function valleyOfAnchor(graph: Graph, anchorId: string): string | undefined {
	let id: string | undefined;
	graph.forEachOutEdge(anchorId, (_edge, attributes) => {
		id = attributes.valleyId as string;
	});
	if (id) return id;
	let best = -1;
	graph.forEachInEdge(anchorId, (_edge, attributes, source) => {
		const order = Number(graph.getNodeAttribute(source, 'order')) || 0;
		if (order > best) {
			best = order;
			id = attributes.valleyId as string;
		}
	});
	return id;
}

/** The ridge an anchor's handle stands for: that of its longest link. */
export function ridgeOfAnchor(graph: Graph, anchorId: string): string | undefined {
	let id: string | undefined;
	let longest = -1;
	graph.forEachEdge(anchorId, (_edge, attributes, source, target) => {
		const length = onGround(graph, source, target);
		if (length > longest) {
			longest = length;
			id = attributes.ridgeId as string;
		}
	});
	return id;
}
