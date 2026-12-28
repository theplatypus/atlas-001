<script lang="ts">
	import { language } from '$i18n/language.svelte.js';

	/**
	 * A number typed as the interface's language writes it. A text field, since
	 * the browser would choose the decimal sign of a number field itself; the
	 * arrow keys step it all the same. What is not a number puts back the value.
	 */
	let {
		value,
		min,
		max,
		step,
		digits,
		live = false,
		id,
		testid,
		onvalue
	}: {
		value: number;
		min: number;
		max: number;
		step: number;
		/** The most decimals shown. */
		digits: number;
		/** Whether to give each number as it is typed, rather than once it is confirmed. */
		live?: boolean;
		id?: string;
		testid: string;
		/** Given what was typed, which may be out of range. */
		onvalue: (next: number) => void;
	} = $props();

	const numbers = $derived(language.text.numbers);
	const shown = $derived(numbers.field(value, digits));

	function confirm(field: HTMLInputElement): void {
		const typed = numbers.read(field.value);
		// Confirming what is already shown must not round the value behind it.
		if (typed !== undefined && typed !== numbers.read(shown)) onvalue(typed);
		field.value = shown;
	}

	function onkeydown(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
		const way = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;
		if (way === 0) return;
		event.preventDefault();
		const from = ((numbers.read(event.currentTarget.value) ?? value) - min) / step;
		// The next step of the grid, from a value that may lie between two.
		const steps = way > 0 ? Math.floor(from + 1e-6) + 1 : Math.ceil(from - 1e-6) - 1;
		onvalue(Math.min(max, Math.max(min, min + steps * step)));
		event.currentTarget.value = shown;
	}
</script>

<!-- The decimal keypad of some phones has no minus sign. -->
<input
	{id}
	type="text"
	role="spinbutton"
	inputmode={min < 0 ? 'text' : 'decimal'}
	autocomplete="off"
	value={shown}
	aria-valuenow={value}
	aria-valuemin={min}
	aria-valuemax={max}
	aria-valuetext={shown}
	data-testid={testid}
	oninput={(e) => {
		const typed = numbers.read(e.currentTarget.value);
		if (live && typed !== undefined) onvalue(typed);
	}}
	onchange={(e) => confirm(e.currentTarget)}
	{onkeydown}
/>
