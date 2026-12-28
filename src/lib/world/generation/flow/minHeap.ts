/** Binary min-heap over cell indices, keyed by elevation. */
export class MinHeap {
	readonly #keys: Float64Array;
	readonly #values: Int32Array;
	#size = 0;

	constructor(capacity: number) {
		this.#keys = new Float64Array(capacity + 1);
		this.#values = new Int32Array(capacity + 1);
	}

	get size(): number {
		return this.#size;
	}

	push(value: number, key: number): void {
		let index = ++this.#size;
		this.#keys[index] = key;
		this.#values[index] = value;
		while (index > 1) {
			const parent = index >> 1;
			if (this.#keys[parent]! <= this.#keys[index]!) break;
			this.#swap(parent, index);
			index = parent;
		}
	}

	pop(): number {
		const top = this.#values[1]!;
		this.#keys[1] = this.#keys[this.#size]!;
		this.#values[1] = this.#values[this.#size]!;
		this.#size -= 1;
		let index = 1;
		for (;;) {
			const left = index << 1;
			const right = left + 1;
			let smallest = index;
			if (left <= this.#size && this.#keys[left]! < this.#keys[smallest]!) smallest = left;
			if (right <= this.#size && this.#keys[right]! < this.#keys[smallest]!) smallest = right;
			if (smallest === index) break;
			this.#swap(smallest, index);
			index = smallest;
		}
		return top;
	}

	#swap(a: number, b: number): void {
		const key = this.#keys[a]!;
		const value = this.#values[a]!;
		this.#keys[a] = this.#keys[b]!;
		this.#values[a] = this.#values[b]!;
		this.#keys[b] = key;
		this.#values[b] = value;
	}
}
