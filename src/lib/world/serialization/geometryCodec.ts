import type { Geometry, Position } from '../geometry/geometry.js';
import type { GeometryId } from '../model/ids.js';
import { decodeText, encodeText } from './container.js';

/**
 * A geometry without its coordinates: its id, its type, and how many
 * positions each of its lines or rings has, nested as they are.
 */
type Outline =
	| [GeometryId, 'Point']
	| [GeometryId, 'LineString', number]
	| [GeometryId, 'MultiLineString' | 'Polygon', number[]]
	| [GeometryId, 'MultiPolygon', number[][]];

const BYTES = Float64Array.BYTES_PER_ELEMENT;

/**
 * Geometries as bytes: the length of the outlines, the outlines as JSON,
 * then every coordinate in order as a 64-bit float. Text would be larger, and
 * would turn a `-0` into a `0`.
 */
export function encodeGeometries(
	geometries: Record<GeometryId, Geometry>
): Uint8Array<ArrayBuffer> {
	const outlines: Outline[] = [];
	const positions: Position[][] = [];
	let count = 0;
	/** Queues the positions of a line or ring, and gives their number. */
	const line = (coordinates: Position[]): number => {
		positions.push(coordinates);
		count += coordinates.length;
		return coordinates.length;
	};
	for (const [id, geometry] of Object.entries(geometries)) {
		switch (geometry.type) {
			case 'Point':
				line([geometry.coordinates]);
				outlines.push([id, geometry.type]);
				break;
			case 'LineString':
				outlines.push([id, geometry.type, line(geometry.coordinates)]);
				break;
			case 'MultiLineString':
			case 'Polygon':
				outlines.push([id, geometry.type, geometry.coordinates.map(line)]);
				break;
			case 'MultiPolygon':
				outlines.push([id, geometry.type, geometry.coordinates.map((rings) => rings.map(line))]);
				break;
		}
	}
	const head = encodeText(JSON.stringify(outlines));
	const out = new Uint8Array(4 + head.length + 2 * BYTES * count);
	const view = new DataView(out.buffer);
	view.setUint32(0, head.length, true);
	out.set(head, 4);
	let at = 4 + head.length;
	for (const coordinates of positions) {
		for (const [x, y] of coordinates) {
			view.setFloat64(at, x, true);
			view.setFloat64(at + BYTES, y, true);
			at += 2 * BYTES;
		}
	}
	return out;
}

/** The inverse of `encodeGeometries`. */
export function decodeGeometries(bytes: Uint8Array): Record<GeometryId, Geometry> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let at = 4 + view.getUint32(0, true);
	const outlines = JSON.parse(decodeText(bytes.subarray(4, at))) as Outline[];
	const line = (count: number): Position[] => {
		const coordinates: Position[] = new Array(count);
		for (let i = 0; i < count; i++) {
			coordinates[i] = [view.getFloat64(at, true), view.getFloat64(at + BYTES, true)];
			at += 2 * BYTES;
		}
		return coordinates;
	};
	const geometries: Record<GeometryId, Geometry> = {};
	for (const [id, type, shape] of outlines) {
		switch (type) {
			case 'Point':
				geometries[id] = { type, coordinates: line(1)[0]! };
				break;
			case 'LineString':
				geometries[id] = { type, coordinates: line(shape) };
				break;
			case 'MultiLineString':
			case 'Polygon':
				geometries[id] = { type, coordinates: shape.map(line) };
				break;
			case 'MultiPolygon':
				geometries[id] = { type, coordinates: shape.map((rings) => rings.map(line)) };
				break;
		}
	}
	if (at !== bytes.length) throw new Error('coordinates left over');
	return geometries;
}
