<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { CUSTOM_LIMITS, WORLD_PRESETS, customExtent } from '$world/model/world.js';

	/**
	 * The size of the next world: a preset, or a custom footprint typed in.
	 *
	 * Bound to the store, so the World panel and the welcome card - which both
	 * show it - always agree. A custom footprint is shown as it will actually
	 * be built, limits applied, so a centre too near a pole or the antimeridian
	 * visibly moves rather than silently doing so.
	 */
	let { testid }: { testid: string } = $props();

	const used = $derived(customExtent(editor.customSize));
	const degrees = (value: number, positive: string, negative: string) => {
		const rounded = Math.round(value * 10) / 10;
		if (rounded === 0) return '0°';
		return `${Math.abs(rounded)}°${rounded > 0 ? positive : negative}`;
	};
	const footprint = $derived(
		`${Math.round((used.maxX - used.minX) * 10) / 10} × ${Math.round((used.maxY - used.minY) * 10) / 10}°, ` +
			`${degrees(used.minY, 'N', 'S')}–${degrees(used.maxY, 'N', 'S')}, ` +
			`${degrees(used.minX, 'E', 'W')}–${degrees(used.maxX, 'E', 'W')}`
	);

	const set = (key: keyof typeof editor.customSize, value: string) => {
		editor.customSize = { ...editor.customSize, [key]: Number(value) };
	};
</script>

<div class="size-picker">
	<select
		value={editor.worldPreset}
		onchange={(e) => editor.selectSize(e.currentTarget.value)}
		data-testid={testid}
	>
		{#each WORLD_PRESETS as preset (preset.id)}
			<option value={preset.id}>{preset.label}</option>
		{/each}
		<option value="custom">Custom…</option>
	</select>

	{#if editor.worldPreset === 'custom'}
		<div class="custom">
			<label>
				<span>Width</span>
				<input
					type="number"
					min={CUSTOM_LIMITS.minWidth}
					max={CUSTOM_LIMITS.maxWidth}
					step="1"
					value={editor.customSize.width}
					oninput={(e) => set('width', e.currentTarget.value)}
					data-testid="size-width"
				/>
			</label>
			<label>
				<span>Height</span>
				<input
					type="number"
					min={CUSTOM_LIMITS.minHeight}
					max={CUSTOM_LIMITS.maxHeight}
					step="1"
					value={editor.customSize.height}
					oninput={(e) => set('height', e.currentTarget.value)}
					data-testid="size-height"
				/>
			</label>
			<label>
				<span>Centre lat</span>
				<input
					type="number"
					min={-CUSTOM_LIMITS.maxLat}
					max={CUSTOM_LIMITS.maxLat}
					step="1"
					value={editor.customSize.centerLat}
					oninput={(e) => set('centerLat', e.currentTarget.value)}
					data-testid="size-lat"
				/>
			</label>
			<label>
				<span>Centre lon</span>
				<input
					type="number"
					min={-CUSTOM_LIMITS.maxLon}
					max={CUSTOM_LIMITS.maxLon}
					step="1"
					value={editor.customSize.centerLon}
					oninput={(e) => set('centerLon', e.currentTarget.value)}
					data-testid="size-lon"
				/>
			</label>
			<p class="footprint" data-testid="size-footprint">{footprint}</p>
		</div>
	{/if}
</div>

<style>
	.size-picker {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		min-width: 0;
	}
	select {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.22rem 0.3rem;
		font-size: 0.78rem;
		width: 100%;
	}
	.custom {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.3rem 0.4rem;
	}
	.custom label {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		font-size: 0.68rem;
		color: var(--muted);
		text-align: left;
	}
	.custom input {
		width: 100%;
		box-sizing: border-box;
	}
	.footprint {
		grid-column: 1 / -1;
		margin: 0;
		font-size: 0.7rem;
		color: var(--muted);
		text-align: left;
		font-variant-numeric: tabular-nums;
	}
</style>
