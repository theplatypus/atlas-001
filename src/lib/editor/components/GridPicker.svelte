<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { GRID_LIMITS } from '../suggestedGrid.js';
	import { language } from '$i18n/language.svelte.js';
	import NumberField from './NumberField.svelte';

	/**
	 * The grid of the next world. Bound to the store, like its size, so that the
	 * World panel and the welcome card agree. Says why when the one suggested is
	 * lower than usual. Its label goes by `testid`, which is its id too.
	 */
	let { testid }: { testid: string } = $props();

	const said = $derived(language.text.grid);
	const suggested = $derived(editor.suggestedGrid);
	const lowered = $derived(
		editor.gridSize === suggested.cells && suggested.reason
			? said.lowered[suggested.reason](suggested.usual)
			: null
	);
</script>

<div class="grid-picker">
	<div class="cells" title={said.hint}>
		<NumberField
			min={GRID_LIMITS.min}
			max={GRID_LIMITS.max}
			step={GRID_LIMITS.step}
			digits={0}
			value={editor.gridSize}
			onvalue={(cells) => editor.setGridSize(cells)}
			id={testid}
			{testid}
		/>
		<span>{said.unit}</span>
	</div>
	{#if lowered}<p data-testid="{testid}-note">{lowered}</p>{/if}
</div>

<style>
	.grid-picker {
		min-width: 0;
	}
	.cells {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.1rem 0.4rem;
	}
	/* On a line of its own rather than too narrow to read. */
	.cells > :global(input) {
		flex: 1 1 3.2rem;
		min-width: 0;
	}
	span {
		color: var(--muted);
	}
	p {
		margin: 0.25rem 0 0;
		font-size: 0.7rem;
		line-height: 1.35;
		color: var(--muted);
	}
</style>
