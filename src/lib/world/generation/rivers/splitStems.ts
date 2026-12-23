import type { Position } from '../../geometry/geometry.js';
import { arcDistance } from '../../model/types.js';
import { lengthBetween, lineBetween, pointAt } from './joinStems.js';
import type { JoinedStems, Stem } from './joinStems.js';
import { hypot } from '../../geometry/hypot.js';

/** The cells a stem's water runs through, as flow routing found them. */
export interface StemCourse {
	/** The cells' positions, and past them where the line runs into a lake or onto the coast. */
	path: Position[];
	/** The cell at each point of `path`; at such an end, the river's last cell there. */
	cells: number[];
	/** Whether each point is a cell of its own, not such an end. */
	own: boolean[];
	/** Where on `path` each node the stem runs through lies, in order. */
	joints: number[];
}

/** A node of the split network. `cell` is where its ground and water are read. */
export interface SplitNode {
	id: string;
	x: number;
	y: number;
	cell: number;
	elevation: number;
	accumulation: number;
	discharge: number;
}

export interface SplitReach {
	from: string;
	to: string;
	line: Position[];
	/** Great-circle length of the cells it runs through. */
	length: number;
	cells: number;
	/** The stem it is part of, and the places on that stem's line it runs between. */
	stem: number;
	start: number;
	end: number;
	/** The cells it runs through, in order. */
	through: number[];
}

/** A place a stem must be cut at besides its confluences: a delta's apex. */
export interface Apex {
	node: string;
	at: number;
}

export interface SplitFields {
	height: ArrayLike<number>;
	accumulation: ArrayLike<number>;
	discharge: ArrayLike<number>;
}

/** Confluences this close to a node's place on the grid, in cells, are read at its cell. */
const AT_NODE = 0.05;

/**
 * Cuts joined stems into reaches at their confluences, and works out what
 * each node and reach carries.
 *
 * A confluence that is still where flow routing put it reads the same fields
 * as ever. One that moved, or is new, reads the cell of its river nearest to
 * it; the water of every river that now joins above its old confluence is
 * added on the way there, and taken off where it no longer flows.
 */
export function splitStems(
	stems: Stem[],
	joined: JoinedStems,
	courses: StemCourse[],
	fields: SplitFields,
	/** By stem. */
	deltas: Map<number, Apex>,
	/** The node a stem starts from. */
	sourceOf: (stem: number) => string,
	cell: number,
	span: number
): { nodes: SplitNode[]; reaches: SplitReach[]; apexes: Map<number, { id: string; at: number }> } {
	interface Cut {
		at: number;
		point: Position;
		inflows: number[];
		step: number;
		id: string;
	}
	const { stems: placed, order } = joined;
	/** The stem routing had run through each node. */
	const stemOf = new Map<string, number>();
	stems.forEach((stem, k) => stem.marks.forEach(({ node }) => stemOf.set(node, k)));
	/** The last point of its course that is its own: one that joins another ends on that one's cell. */
	const lastOwn = (k: number): number =>
		Math.max(0, courses[k]!.path.length - (stemOf.has(stems[k]!.end) ? 2 : 1));

	// --- where each stem is cut, and which of its cells lies there ---
	const cuts: Cut[][] = placed.map((stem, k) => {
		const list = stem.confluences.map(({ at, point, inflows }) => ({ at, point, inflows }));
		const apex = deltas.get(k);
		if (apex && !list.some((c) => near(stem.line, c.at, apex.at) <= AT_NODE * cell)) {
			list.push({ at: apex.at, point: pointAt(stem.line, apex.at), inflows: [] });
			list.sort((a, b) => a.at - b.at);
		}
		let last = 0;
		return list.map((c) => {
			last = Math.max(last, stepAt(k, c.at, c.point));
			return { ...c, step: last, id: '' };
		});
	});
	function near(line: Position[], a: number, b: number): number {
		return lengthBetween(line, Math.min(a, b), Math.max(a, b));
	}
	/** The point of stem `k`'s course nearest a place on its line, between the nodes either side of it. */
	function stepAt(k: number, at: number, point: Position, last = lastOwn(k)): number {
		const { path, joints } = courses[k]!;
		const { line, marks } = placed[k]!;
		let from = 0;
		let to = last;
		for (let n = 0; n < marks.length; n++) {
			if (near(line, marks[n]!.at, at) <= AT_NODE * cell) return joints[n]!;
			if (marks[n]!.at < at) from = joints[n]!;
			else {
				to = joints[n]!;
				break;
			}
		}
		let best = from;
		let least = Infinity;
		for (let i = from; i <= to; i++) {
			let dx = path[i]![0] - point[0];
			if (span > 0) dx -= span * Math.round(dx / span);
			const d = hypot(dx, path[i]![1] - point[1]);
			if (d < least) {
				least = d;
				best = i;
			}
		}
		return best;
	}

	// --- names: the node a river was to join keeps its id, on the lowest of its confluences ---
	const holder = new Map<string, { stem: number; cut: Cut }>();
	cuts.forEach((list, k) => {
		for (const cut of list) {
			for (const inflow of cut.inflows) {
				const node = stems[inflow]!.end;
				if (!stemOf.has(node)) continue;
				const held = holder.get(node);
				const home = stemOf.get(node) === k;
				const heldHome = held !== undefined && stemOf.get(node) === held.stem;
				if (!held || (home && !heldHome) || (home === heldHome && held.stem === k)) {
					holder.set(node, { stem: k, cut });
				}
			}
		}
	});
	const apexes = new Map<number, { id: string; at: number }>();
	const extra = new Map<string, number>();
	cuts.forEach((list, k) => {
		const apex = deltas.get(k);
		for (const cut of list) {
			if (apex && near(placed[k]!.line, cut.at, apex.at) <= AT_NODE * cell && !apexes.has(k)) {
				// An apex at a confluence that has since moved leaves it its id.
				const held = holder.get(apex.node);
				cut.id = held && held.cut !== cut ? `${apex.node}_a` : apex.node;
				apexes.set(k, { id: cut.id, at: cut.at });
				continue;
			}
			const names = cut.inflows.map((inflow) => stems[inflow]!.end);
			const own = names.filter((node) => holder.get(node)?.cut === cut).sort()[0];
			if (own) {
				cut.id = own;
				continue;
			}
			const base = names.sort()[0]!;
			const n = (extra.get(base) ?? 0) + 1;
			extra.set(base, n);
			cut.id = `${base}_c${n}`;
		}
	});

	// --- the last of its own course each stem still runs through ---
	const endStep = new Int32Array(stems.length);
	stems.forEach((_stem, k) => {
		const { line, on } = placed[k]!;
		if (!on) endStep[k] = lastOwn(k);
		else if (line.length > 0) {
			endStep[k] = stepAt(k, line.length - 1, line[line.length - 1]!);
			const last = cuts[k]!.at(-1);
			if (last) endStep[k] = Math.max(endStep[k]!, last.step);
		}
	});

	// --- the water at a place on a stem, with every river where it now joins ---
	/** Where the fields have a stem's water arrive: on which stem, and at which point of its course. */
	const arrival = (k: number): { stem: number; step: number } | undefined => {
		const end = stems[k]!.routed ?? stems[k]!.end;
		const stem = stemOf.get(end);
		if (stem === undefined) return undefined;
		const n = stems[stem]!.marks.findIndex((mark) => mark.node === end);
		const step = courses[stem]!.joints[n]!;
		// Past where that one now ends, it went on down it to the next.
		return step <= endStep[stem]! ? { stem, step } : arrival(stem);
	};
	const before: { stem: number; step: number }[][] = stems.map(() => []);
	const after: { stem: number; at: number }[][] = stems.map(() => []);
	stems.forEach((_stem, k) => {
		const was = arrival(k);
		if (was) before[was.stem]!.push({ stem: k, step: was.step });
		const now = placed[k]!.on;
		if (now) after[now.stem]!.push({ stem: k, at: now.at });
	});
	/** What each stem hands on where it now ends. */
	const handed = new Map<ArrayLike<number>, Float64Array>();
	const carried = (field: ArrayLike<number>, k: number, at: number, step: number): number => {
		// The fields count every river from where routing had it join. Those are
		// taken off there, as the fields have them, and put on where they join
		// now, with whatever they gained or lost on the way. What a river gathers
		// past the place it now ends stays where the fields have it.
		let change = 0;
		for (const b of before[k]!) {
			if (b.step <= step) change -= field[courses[b.stem]!.cells[endStep[b.stem]!]!]!;
		}
		for (const a of after[k]!) if (a.at <= at) change += handed.get(field)![a.stem]!;
		const here = field[courses[k]!.cells[step]!]!;
		// Unchanged to the last digit where nothing moved.
		return Math.abs(change) < 1e-6 * Math.max(1, here) ? here : Math.max(0, here + change);
	};
	for (const field of [fields.accumulation, fields.discharge]) {
		const values = new Float64Array(stems.length);
		handed.set(field, values);
		// From the headwaters down: a stem comes after every one that ends on it.
		for (let n = order.length - 1; n >= 0; n--) {
			const k = order[n]!;
			values[k] = carried(field, k, Infinity, endStep[k]!);
		}
	}

	// --- nodes and reaches, from the headwaters down, so that heights only fall ---
	const nodes = new Map<string, SplitNode>();
	const reaches: SplitReach[] = [];
	const lowest = new Float64Array(stems.length).fill(Infinity);
	for (let n = order.length - 1; n >= 0; n--) {
		const k = order[n]!;
		const { line, on } = placed[k]!;
		if (line.length < 2) continue;
		const { path, cells, own } = courses[k]!;
		let height = Infinity;
		const addNode = (id: string, at: number, step: number, inflows: number[]): void => {
			const [x, y] = pointAt(line, at);
			height = Math.min(height, fields.height[cells[step]!]!);
			for (const inflow of inflows) height = Math.min(height, lowest[inflow]!);
			// Several rivers may end at one sink, or one edge of the world.
			const there = nodes.get(id);
			if (there) height = Math.min(height, there.elevation);
			nodes.set(id, {
				id,
				x,
				y,
				cell: cells[step]!,
				elevation: height,
				accumulation: carried(fields.accumulation, k, at, step),
				discharge: carried(fields.discharge, k, at, step)
			});
		};
		const addReach = (
			from: string,
			to: string,
			[start, a]: [number, number],
			[end, b]: [number, number]
		): void => {
			const drawn = lineBetween(line, start, end);
			let length = 0;
			let count = 0;
			for (let i = a; i <= b; i++) {
				if (own[i]) count += 1;
				if (i > a)
					length += arcDistance(path[i - 1]![0], path[i - 1]![1], path[i]![0], path[i]![1]);
			}
			if (length === 0) {
				// Within one cell: as long as it is drawn.
				for (let i = 1; i < drawn.length; i++) {
					length += arcDistance(drawn[i - 1]![0], drawn[i - 1]![1], drawn[i]![0], drawn[i]![1]);
				}
			}
			reaches.push({
				from,
				to,
				line: drawn,
				length,
				cells: Math.max(1, count),
				stem: k,
				start,
				end,
				through: cells.slice(a, b + 1)
			});
		};
		let from = sourceOf(k);
		let place: [number, number] = [0, 0];
		addNode(from, 0, 0, []);
		for (const cut of cuts[k]!) {
			addNode(cut.id, cut.at, cut.step, cut.inflows);
			addReach(from, cut.id, place, [cut.at, cut.step]);
			from = cut.id;
			place = [cut.at, cut.step];
		}
		lowest[k] = height;
		// Down to the cell it joins the other river at, if it still does there.
		const end = line.length - 1;
		const full = courses[k]!.path.length - 1;
		const reached = on ? Math.max(endStep[k]!, stepAt(k, end, line[end]!, full)) : full;
		const last: [number, number] = [end, reached];
		if (on) {
			const to = cuts[on.stem]!.find((cut) => cut.inflows.includes(k))!.id;
			addReach(from, to, place, last);
		} else {
			addNode(stems[k]!.end, last[0], last[1], []);
			addReach(from, stems[k]!.end, place, last);
		}
	}
	return { nodes: [...nodes.values()], reaches, apexes };
}
