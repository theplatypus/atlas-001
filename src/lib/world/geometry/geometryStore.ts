import type { GeometryId } from '../model/ids.js';
import type { Geometry } from './geometry.js';

/** Geometry is kept independent from graph topology; graphs hold geometry ids. */
export class GeometryStore {
	readonly #items = new Map<GeometryId, Geometry>();

	has(id: GeometryId): boolean {
		return this.#items.has(id);
	}

	get(id: GeometryId): Geometry | undefined {
		return this.#items.get(id);
	}

	require(id: GeometryId): Geometry {
		const g = this.#items.get(id);
		if (!g) throw new Error(`Geometry not found: ${id}`);
		return g;
	}

	set(id: GeometryId, geometry: Geometry): void {
		this.#items.set(id, geometry);
	}

	delete(id: GeometryId): boolean {
		return this.#items.delete(id);
	}

	deleteWithPrefix(prefix: string): number {
		let removed = 0;
		for (const id of [...this.#items.keys()]) {
			if (id.startsWith(prefix)) {
				this.#items.delete(id);
				removed += 1;
			}
		}
		return removed;
	}

	get size(): number {
		return this.#items.size;
	}

	ids(): GeometryId[] {
		return [...this.#items.keys()].sort();
	}

	/** Ids starting with `prefix`, sorted, so the order never depends on insertion. */
	idsWithPrefix(prefix: string): GeometryId[] {
		const ids: GeometryId[] = [];
		for (const id of this.#items.keys()) if (id.startsWith(prefix)) ids.push(id);
		return ids.sort();
	}

	clear(): void {
		this.#items.clear();
	}

	export(): Record<GeometryId, Geometry> {
		const out: Record<GeometryId, Geometry> = {};
		for (const id of this.ids()) out[id] = this.require(id);
		return out;
	}

	static import(data: Record<GeometryId, Geometry>): GeometryStore {
		const store = new GeometryStore();
		for (const [id, geometry] of Object.entries(data)) store.set(id, geometry);
		return store;
	}
}
