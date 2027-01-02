<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { nextGrid } from '../suggestedGrid.js';
	import { language } from '$i18n/language.svelte.js';

	/**
	 * The grid of the next world, changed a step at a time: only some values are
	 * of use, so none is typed. Says why when the one suggested is lower than
	 * usual. Its label goes by the id `world-grid`.
	 */
	const said = $derived(language.text.grid);
	const suggested = $derived(editor.suggestedGrid);
	const lowered = $derived(
		editor.gridSize === suggested.cells && suggested.reason
			? said.lowered[suggested.reason](suggested.usual)
			: null
	);
</script>

{#snippet step(towards: 'coarser' | 'finer', sign: string)}
	{@const next = nextGrid(editor.gridSize, towards)}
	<button
		title={said[towards]}
		aria-label={said[towards]}
		disabled={next === undefined}
		onclick={() => next !== undefined && (editor.gridSize = next)}
		data-testid="world-grid-{towards}"
	>
		{sign}
	</button>
{/snippet}

<div class="grid-picker">
	<div class="cells" title={said.hint}>
		{@render step('coarser', '−')}
		<span class="value">
			<output id="world-grid" data-testid="world-grid">{editor.gridSize}</output>
			{said.unit}
		</span>
		{@render step('finer', '+')}
	</div>
	{#if lowered}<p data-testid="world-grid-note">{lowered}</p>{/if}
</div>

<style>
	.grid-picker {
		min-width: 0;
	}
	.cells {
		display: flex;
		align-items: center;
		gap: 0.3rem;
	}
	button {
		flex: none;
		width: 2rem;
		padding: 0.25rem 0;
		/* Quick presses are not a double tap to zoom. */
		touch-action: manipulation;
	}
	@media (pointer: coarse) {
		button {
			width: 2.6rem;
			padding-block: 0.5rem;
		}
	}
	.value {
		flex: 1;
		min-width: 0;
		text-align: center;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	output {
		color: var(--text);
	}
	p {
		margin: 0.25rem 0 0;
		font-size: 0.7rem;
		line-height: 1.35;
		color: var(--muted);
	}
</style>
