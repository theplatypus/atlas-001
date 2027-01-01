<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';
	import NumberField from './NumberField.svelte';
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
	const said = $derived(language.text.size);
	const n = $derived(language.text.numbers);
	const footprint = $derived(
		`${n.plain(used.maxX - used.minX, 1)} × ${n.write('angle', used.maxY - used.minY, 1)}, ` +
			`${n.latitude(used.minY)}–${n.latitude(used.maxY)}, ` +
			`${n.longitude(used.minX)}–${n.longitude(used.maxX)}`
	);

	const set = (key: keyof typeof editor.customSize, value: number) => {
		editor.setCustomSize({ ...editor.customSize, [key]: value });
	};
</script>

<div class="size-picker">
	<select
		value={editor.worldPreset}
		onchange={(e) => editor.selectSize(e.currentTarget.value)}
		data-testid={testid}
	>
		{#each WORLD_PRESETS as preset (preset.id)}
			<option value={preset.id}>{language.text.world.sizes[preset.id] ?? preset.id}</option>
		{/each}
		<option value="custom">{said.custom}</option>
	</select>

	{#if editor.worldPreset === 'custom'}
		<div class="custom">
			<label>
				<span>{said.width}</span>
				<NumberField
					min={CUSTOM_LIMITS.minWidth}
					max={CUSTOM_LIMITS.maxWidth}
					step={1}
					digits={2}
					live
					value={editor.customSize.width}
					onvalue={(next) => set('width', next)}
					testid="size-width"
				/>
			</label>
			<label>
				<span>{said.height}</span>
				<NumberField
					min={CUSTOM_LIMITS.minHeight}
					max={CUSTOM_LIMITS.maxHeight}
					step={1}
					digits={2}
					live
					value={editor.customSize.height}
					onvalue={(next) => set('height', next)}
					testid="size-height"
				/>
			</label>
			<label>
				<span>{said.latitude}</span>
				<NumberField
					min={-CUSTOM_LIMITS.maxLat}
					max={CUSTOM_LIMITS.maxLat}
					step={1}
					digits={2}
					live
					value={editor.customSize.centerLat}
					onvalue={(next) => set('centerLat', next)}
					testid="size-lat"
				/>
			</label>
			<label>
				<span>{said.longitude}</span>
				<NumberField
					min={-CUSTOM_LIMITS.maxLon}
					max={CUSTOM_LIMITS.maxLon}
					step={1}
					digits={2}
					live
					value={editor.customSize.centerLon}
					onvalue={(next) => set('centerLon', next)}
					testid="size-lon"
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
	.custom :global(input) {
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
