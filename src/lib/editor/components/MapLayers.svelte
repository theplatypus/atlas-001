<script lang="ts">
	import { DELTA_LAND_RAMP, SEDIMENT_RAMP } from '../../rendering/fieldImage.js';
	import type { RampStop } from '../../rendering/fieldImage.js';
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';

	type MapLayer = typeof editor.fieldLayer;
	type Tint = typeof editor.baseLayer;

	/**
	 * The map's layers, as one menu on the map itself.
	 *
	 * Three questions, asked in the order a map is read: what the map shows
	 * (one field, chosen like a basemap), what the regions add on top of it
	 * (a tint and their borders), and which lines are drawn over everything.
	 * Each question has one control, so nothing appears twice - biomes are a
	 * map, not also a region tint.
	 */
	let open = $state(false);

	const text = $derived(language.text);
	const said = $derived(text.layers);

	const MAPS = [
		'elevation',
		'biomes',
		'temperature',
		'moisture',
		'growingSeason',
		'tectonics',
		'sediment',
		'deltaLand',
		'none'
	] as const satisfies readonly MapLayer[];
	const SEASONS = ['temperature', 'summer', 'winter'] as const satisfies readonly MapLayer[];
	const HANDLES: readonly (typeof editor.handles)[] = [
		'regions',
		'rivers',
		'plates',
		'hotspots',
		'skeleton',
		'none'
	];
	let root: HTMLDivElement;
	/** A press anywhere outside the menu - on the map most of all - closes it. */
	function closeOutside(event: PointerEvent): void {
		if (open && root && !root.contains(event.target as Node)) open = false;
	}
	/**
	 * Heights between contour lines on offer, in metres, on land and at sea
	 * alike; every fourth is drawn heavier.
	 */
	const CONTOUR_INTERVALS = [50, 100, 250, 500, 1000];
	const TINTS: readonly Tint[] = ['plain', 'land', 'plate', 'debug'];

	const css = (stop: RampStop) => `rgb(${stop.color.join(' ')})`;
	/** The sediment ramp's stops, evenly spaced: each is about ten times the last. */
	const sedimentRamp = `linear-gradient(to right, ${SEDIMENT_RAMP.map(css).join(', ')})`;

	const isTemperature = (layer: MapLayer) =>
		layer === 'temperature' || layer === 'summer' || layer === 'winter';
	const isShown = (map: MapLayer) =>
		map === 'temperature' ? isTemperature(editor.fieldLayer) : editor.fieldLayer === map;
	const current = $derived(said.maps[MAPS.find(isShown) ?? 'none']);

	function chooseMap(layer: MapLayer): void {
		// Picking Temperature again keeps whichever season is showing.
		if (layer === 'temperature' && isTemperature(editor.fieldLayer)) return;
		editor.fieldLayer = layer;
	}
</script>

<svelte:window
	onkeydown={(e) => e.key === 'Escape' && (open = false)}
	onpointerdown={closeOutside}
/>

<div class="layers" class:open bind:this={root}>
	<button
		class="toggle"
		data-testid="layers-toggle"
		aria-expanded={open}
		aria-controls="map-layers"
		title={said.toggle}
		onclick={() => (open = !open)}
	>
		<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
			<path d="M8 1.5 1.5 5 8 8.5 14.5 5Z" fill="currentColor" opacity="0.9" />
			<path d="m1.5 8 6.5 3.5L14.5 8" fill="none" stroke="currentColor" stroke-width="1.3" />
			<path d="m1.5 11 6.5 3.5 6.5-3.5" fill="none" stroke="currentColor" stroke-width="1.3" />
		</svg>
		<span>{current}</span>
		<span class="chevron" aria-hidden="true">{open ? '▴' : '▾'}</span>
	</button>

	{#if open}
		<div
			class="menu"
			id="map-layers"
			data-testid="layers-menu"
			role="group"
			aria-label={said.title}
		>
			<section>
				<h3>{said.map}</h3>
				<div class="chips">
					{#each MAPS as map (map)}
						<button
							class="chip"
							class:active={isShown(map)}
							aria-pressed={isShown(map)}
							data-testid={`map-${map}`}
							onclick={() => chooseMap(map)}>{said.maps[map]}</button
						>
					{/each}
				</div>
				{#if isTemperature(editor.fieldLayer)}
					<div class="segmented" role="group" aria-label={said.season}>
						{#each SEASONS as season (season)}
							<button
								class:active={editor.fieldLayer === season}
								aria-pressed={editor.fieldLayer === season}
								data-testid={`season-${season}`}
								onclick={() => (editor.fieldLayer = season)}>{said.seasons[season]}</button
							>
						{/each}
					</div>
				{/if}
				{#if editor.fieldLayer === 'sediment'}
					<div class="legend" data-testid="sediment-legend">
						<div class="ramp" style:background={sedimentRamp}></div>
						<div class="ticks">
							{#each SEDIMENT_RAMP as stop (stop.at)}
								<span>{text.numbers.write('elevation', stop.at)}</span>
							{/each}
						</div>
						<p class="note">{said.sedimentNote}</p>
					</div>
				{:else if editor.fieldLayer === 'deltaLand'}
					<p class="note swatch" data-testid="delta-land-legend">
						<span style:background={css(DELTA_LAND_RAMP[1]!)}></span>
						{editor.shownField ? said.deltaLand : said.noDeltaLand}
					</p>
				{/if}
				{#if editor.fieldLayer === 'biomes'}
					<p class="note" data-testid="biome-borders-note">
						{editor.biomesFollowRegions ? said.biomesByRegion : said.biomesByCell}
						{said.biomesWhere}
					</p>
				{/if}
				<label class="check">
					<input type="checkbox" bind:checked={editor.hillshade} data-testid="hillshade" />
					{said.hillshade}
				</label>
			</section>

			<section>
				<h3>{said.regions}</h3>
				<div class="segmented" role="group" aria-label={said.tintBy}>
					{#each TINTS as tint (tint)}
						<button
							class:active={editor.baseLayer === tint}
							aria-pressed={editor.baseLayer === tint}
							data-testid={`tint-${tint}`}
							onclick={() => (editor.baseLayer = tint)}>{said.tints[tint]}</button
						>
					{/each}
				</div>
				<label class="check">
					<input type="checkbox" bind:checked={editor.showRegions} data-testid="show-regions" />
					{said.borders}
				</label>
			</section>

			<section>
				<h3>{said.onTop}</h3>
				<div class="checks">
					<label class="check">
						<input
							type="checkbox"
							bind:checked={editor.showCoastline}
							data-testid="show-coastline"
						/>
						{said.coastline}
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showRivers} data-testid="show-rivers" />
						{said.rivers}
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showLakes} data-testid="show-lakes" />
						{said.lakes}
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showContours} data-testid="show-contours" />
						{said.contours}
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showSeaIce} data-testid="show-sea-ice" />
						{said.seaIce}
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showPlates} data-testid="show-plates" />
						{said.plates}
					</label>
					<label class="check">
						<input
							type="checkbox"
							bind:checked={editor.showIntraplate}
							data-testid="show-intraplate"
						/>
						{said.intraplate}
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showAdjacency} />
						{said.adjacency}
					</label>
				</div>
				{#if editor.showContours}
					<label class="row wide">
						<span>{said.contourInterval}</span>
						<select bind:value={editor.contourInterval} data-testid="contour-interval">
							{#each CONTOUR_INTERVALS as interval (interval)}
								<option value={interval}>{text.numbers.write('elevation', interval)}</option>
							{/each}
						</select>
					</label>
					<label class="row wide">
						<span>{said.contourStyle}</span>
						<select bind:value={editor.contourStyle} data-testid="contour-style">
							<option value="plain">{said.contourPlain}</option>
							<option value="illuminated">{said.contourIlluminated}</option>
						</select>
					</label>
					<label class="check">
						<input
							type="checkbox"
							bind:checked={editor.contourLabels}
							data-testid="contour-labels"
						/>
						{said.contourLabels}
					</label>
				{/if}
			</section>

			<section>
				<h3>{said.handles}</h3>
				<div class="chips thirds" role="group" aria-label={said.handlesToDrag}>
					{#each HANDLES as handle (handle)}
						<button
							class="chip"
							class:active={editor.handles === handle}
							aria-pressed={editor.handles === handle}
							data-testid={`handles-${handle}`}
							title={said.handleKinds[handle].title}
							onclick={() => (editor.handles = handle)}>{said.handleKinds[handle].label}</button
						>
					{/each}
				</div>
			</section>

			<section>
				<h3>{said.display}</h3>
				<div class="segmented" role="group" aria-label={said.shape}>
					<button
						class:active={!editor.globeView}
						aria-pressed={!editor.globeView}
						data-testid="projection-flat"
						onclick={() => (editor.globeView = false)}>{said.flat}</button
					>
					<button
						class:active={editor.globeView}
						aria-pressed={editor.globeView}
						data-testid="projection-globe"
						onclick={() => (editor.globeView = true)}>{said.globe}</button
					>
				</div>
				<label class="check">
					<input type="checkbox" bind:checked={editor.terrain3d} data-testid="terrain-3d" />
					{said.relief3d}
				</label>
			</section>
		</div>
	{/if}
</div>

<style>
	.layers {
		position: absolute;
		top: 0.75rem;
		/* Beside the preferences button. */
		right: 4.5rem;
		z-index: 3;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.35rem;
		max-height: calc(100% - 5rem);
		font-size: 0.78rem;
	}
	.toggle {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		background: rgba(10, 15, 26, 0.9);
		padding: 0.4rem 0.6rem;
		box-shadow: 0 2px 10px rgb(0 0 0 / 0.35);
	}
	.layers.open .toggle {
		border-color: #4a6a94;
	}
	.chevron {
		color: var(--muted);
		font-size: 0.7rem;
	}
	.menu {
		width: 17rem;
		overflow-y: auto;
		background: rgba(12, 18, 30, 0.96);
		border: 1px solid var(--border);
		border-radius: 6px;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.45);
		padding: 0.25rem 0.7rem 0.6rem;
		display: flex;
		flex-direction: column;
	}
	section {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		padding: 0.5rem 0;
	}
	section + section {
		border-top: 1px solid var(--border);
	}
	h3 {
		margin: 0;
		font-size: 0.68rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.chips {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.25rem;
	}
	.chips.thirds {
		grid-template-columns: repeat(3, 1fr);
	}
	.chip {
		text-align: left;
		padding: 0.3rem 0.5rem;
		background: var(--surface-2);
	}
	.chip.active,
	.segmented button.active {
		background: #24406a;
		border-color: #5d86bd;
		color: #fff;
	}
	.segmented {
		display: flex;
	}
	.segmented button {
		flex: 1;
		padding: 0.25rem 0.3rem;
		border-radius: 0;
		background: var(--surface-2);
		white-space: nowrap;
	}
	.segmented button + button {
		border-left: none;
	}
	.segmented button:first-child {
		border-radius: 4px 0 0 4px;
	}
	.segmented button:last-child {
		border-radius: 0 4px 4px 0;
	}
	.checks {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.2rem 0.4rem;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		color: var(--text);
	}
	.check input {
		margin: 0;
	}
	.note {
		margin: 0;
		font-size: 0.7rem;
		color: var(--muted);
	}
	.ramp {
		height: 0.55rem;
		border-radius: 3px;
	}
	.ticks {
		display: flex;
		justify-content: space-between;
		font-size: 0.68rem;
		color: var(--muted);
		margin: 0.15rem 0 0.3rem;
	}
	.swatch {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.swatch span {
		flex: none;
		width: 0.8rem;
		height: 0.8rem;
		border-radius: 2px;
	}
	.row {
		display: grid;
		grid-template-columns: 3rem 1fr;
		align-items: center;
		gap: 0.4rem;
	}
	.row.wide {
		grid-template-columns: auto 1fr;
	}
	.row select {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.22rem 0.3rem;
		font-size: 0.78rem;
	}
</style>
