import type { Position } from '../../geometry/geometry.js';

/** One segment of a line, as `SegmentGrid.near` reports it: in the frame of the place asked about. */
export interface GridSegment {
	/** Which line it belongs to. */
	owner: number;
	/** Its end's place on the line: segment `i` runs from point `i - 1` to point `i`. */
	index: number;
	ax: number;
	ay: number;
	bx: number;
	by: number;
	/** What was added to its longitudes to bring it into that frame: whole turns of the world. */
	turn: number;
}

/** The box a set of lines lies in: minX, minY, maxX, maxY. */
export type LineBounds = [number, number, number, number];

export function boundsOf(lines: Iterable<Position[]>): LineBounds {
	const bounds: LineBounds = [Infinity, Infinity, -Infinity, -Infinity];
	for (const line of lines) {
		for (const [x, y] of line) {
			if (x < bounds[0]) bounds[0] = x;
			if (y < bounds[1]) bounds[1] = y;
			if (x > bounds[2]) bounds[2] = x;
			if (y > bounds[3]) bounds[3] = y;
		}
	}
	return bounds[0] <= bounds[2] ? bounds : [0, 0, 0, 0];
}

/**
 * Segments of lines in a grid of square buckets, to find those near a place
 * without comparing every two. On a world that wraps round, the buckets do
 * too: a line running past the seam is found from either side of it.
 */
export class SegmentGrid {
	/** The first entry of each bucket's list, -1 for none; then by entry, its segment and the next. */
	private readonly first: Int32Array;
	private readonly entries: number[] = [];
	private readonly owners: number[] = [];
	private readonly indices: number[] = [];
	private readonly coordinates: number[] = [];
	/** The last query that visited each segment. */
	private readonly visited: number[] = [];
	private query = 0;
	private readonly minX: number;
	private readonly minY: number;
	private readonly width: number;
	private readonly columns: number;
	private readonly rows: number;

	/**
	 * @param size how wide a bucket is, in world units
	 * @param bounds where the lines lie; what runs past them goes to the outermost buckets
	 * @param span the width of a world that wraps round, 0 for one that does not
	 */
	constructor(
		private readonly size: number,
		bounds: LineBounds,
		private readonly span = 0
	) {
		const [minX, minY, maxX, maxY] = bounds;
		this.minX = minX;
		this.minY = minY;
		this.columns = Math.max(
			1,
			Math.floor((span > 0 ? span : maxX - minX) / size) + (span > 0 ? 0 : 1)
		);
		this.width = span > 0 ? span / this.columns : size;
		this.rows = Math.floor((maxY - minY) / size) + 1;
		this.first = new Int32Array(this.columns * this.rows).fill(-1);
	}

	add(owner: number, line: Position[]): void {
		for (let i = 1; i < line.length; i++) {
			const [ax, ay] = line[i - 1]!;
			const [bx, by] = line[i]!;
			const id = this.owners.length;
			this.owners.push(owner);
			this.indices.push(i);
			this.visited.push(0);
			this.coordinates.push(ax, ay, bx, by);
			const u1 = this.column(Math.max(ax, bx));
			const v1 = this.row(Math.max(ay, by));
			for (let u = this.column(Math.min(ax, bx)); u <= u1; u++) {
				for (let v = this.row(Math.min(ay, by)); v <= v1; v++) {
					const bucket = this.bucket(u, v);
					this.entries.push(id, this.first[bucket]!);
					this.first[bucket] = this.entries.length - 2;
				}
			}
		}
	}

	/** Calls `visit` once for every segment that may come within `pad` of the segment from `a` to `b`. */
	near(a: Position, b: Position, pad: number, visit: (segment: GridSegment) => void): void {
		const query = ++this.query;
		const { span, coordinates } = this;
		const u1 = this.column(Math.max(a[0], b[0]) + pad);
		const v0 = this.row(Math.min(a[1], b[1]) - pad);
		const v1 = this.row(Math.max(a[1], b[1]) + pad);
		for (let u = this.column(Math.min(a[0], b[0]) - pad); u <= u1; u++) {
			for (let v = v0; v <= v1; v++) {
				for (let e = this.first[this.bucket(u, v)]!; e >= 0; e = this.entries[e + 1]!) {
					const id = this.entries[e]!;
					if (this.visited[id] === query) continue;
					this.visited[id] = query;
					const x = coordinates[4 * id]!;
					const turn = span > 0 ? span * Math.round((a[0] - x) / span) : 0;
					visit({
						owner: this.owners[id]!,
						index: this.indices[id]!,
						ax: x + turn,
						ay: coordinates[4 * id + 1]!,
						bx: coordinates[4 * id + 2]! + turn,
						by: coordinates[4 * id + 3]!,
						turn
					});
				}
			}
		}
	}

	/** Not yet brought into the world where it wraps round. */
	private column(x: number): number {
		const u = Math.floor((x - this.minX) / this.width);
		return this.span > 0 ? u : Math.min(this.columns - 1, Math.max(0, u));
	}

	private row(y: number): number {
		return Math.min(this.rows - 1, Math.max(0, Math.floor((y - this.minY) / this.size)));
	}

	private bucket(u: number, v: number): number {
		const { columns } = this;
		return v * columns + (u >= 0 && u < columns ? u : ((u % columns) + columns) % columns);
	}
}

/** How far along the segment from `a` to `b`, 0 to 1, the place nearest (x, y) lies. */
export function nearestOn(
	x: number,
	y: number,
	ax: number,
	ay: number,
	bx: number,
	by: number
): number {
	const dx = bx - ax;
	const dy = by - ay;
	const length2 = dx * dx + dy * dy;
	if (length2 === 0) return 0;
	return Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length2));
}
