import type { FieldId } from '../model/ids.js';
import { ScalarField } from './scalarField.js';

export class FieldStore {
	readonly #fields = new Map<FieldId, ScalarField>();

	has(id: FieldId): boolean {
		return this.#fields.has(id);
	}

	get(id: FieldId): ScalarField | undefined {
		return this.#fields.get(id);
	}

	require(id: FieldId): ScalarField {
		const f = this.#fields.get(id);
		if (!f) throw new Error(`Field not found: ${id}`);
		return f;
	}

	set(id: FieldId, field: ScalarField): void {
		this.#fields.set(id, field);
	}

	delete(id: FieldId): boolean {
		return this.#fields.delete(id);
	}

	ids(): FieldId[] {
		return [...this.#fields.keys()].sort();
	}

	clear(): void {
		this.#fields.clear();
	}
}

export { ScalarField };
