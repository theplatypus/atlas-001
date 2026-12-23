<script lang="ts">
	import { GEOMETRY_DETAIL } from '../geometryDetail.js';
	import type { GeometryDetail } from '../geometryDetail.js';
	import { DELTA_LAND_RAMP, SEDIMENT_RAMP } from '../../rendering/fieldImage.js';
	import type { RampStop } from '../../rendering/fieldImage.js';
	import { editor } from '../stores/editorStore.svelte.js';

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

	const MAPS: { value: MapLayer; label: string }[] = [
		{ value: 'elevation', label: 'Relief' },
		{ value: 'biomes', label: 'Biomes' },
		{ value: 'temperature', label: 'Temperature' },
		{ value: 'moisture', label: 'Moisture' },
		{ value: 'growingSeason', label: 'Growing season' },
		{ value: 'tectonics', label: 'Tectonic uplift' },
		{ value: 'sediment', label: 'Sediment' },
		{ value: 'deltaLand', label: 'Delta land' },
		{ value: 'none', label: 'Blank' }
	];
	const SEASONS: { value: MapLayer; label: string }[] = [
		{ value: 'temperature', label: 'Annual' },
		{ value: 'summer', label: 'Warmest month' },
		{ value: 'winter', label: 'Coldest month' }
	];
	const HANDLES: { value: typeof editor.handles; label: string; title: string }[] = [
		{ value: 'regions', label: 'Regions', title: 'Control points: drag to reshape regions' },
		{ value: 'rivers', label: 'Rivers', title: 'River nodes: drag to bend rivers' },
		{
			value: 'plates',
			label: 'Plates',
			title: 'Motion arrows: drag a tip to change how a plate moves'
		},
		{
			value: 'hotspots',
			label: 'Hotspots',
			title: 'Hotspots: drag to move, shift-click to add, click to inspect'
		},
		{
			value: 'skeleton',
			label: 'Skeleton',
			title: 'Ridges and valleys: drag an anchor to move it, and the terrain follows'
		},
		{ value: 'none', label: 'None', title: 'No handles: the map is only for looking and selecting' }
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
	const TINTS: { value: Tint; label: string }[] = [
		{ value: 'plain', label: 'None' },
		{ value: 'land', label: 'Land / sea' },
		{ value: 'plate', label: 'Plates' },
		{ value: 'debug', label: 'Debug' }
	];

	const css = (stop: RampStop) => `rgb(${stop.color.join(' ')})`;
	/** The sediment ramp's stops, evenly spaced: each is about ten times the last. */
	const sedimentRamp = `linear-gradient(to right, ${SEDIMENT_RAMP.map(css).join(', ')})`;

	const isTemperature = (layer: MapLayer) =>
		layer === 'temperature' || layer === 'summer' || layer === 'winter';
	const current = $derived(
		MAPS.find((m) =>
			isTemperature(editor.fieldLayer) ? m.value === 'temperature' : m.value === editor.fieldLayer
		)?.label ?? 'Map'
	);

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
		title="Choose what the map shows"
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
			aria-label="Map layers"
		>
			<section>
				<h3>Map</h3>
				<div class="chips">
					{#each MAPS as map (map.value)}
						{@const active =
							map.value === 'temperature'
								? isTemperature(editor.fieldLayer)
								: editor.fieldLayer === map.value}
						<button
							class="chip"
							class:active
							aria-pressed={active}
							data-testid={`map-${map.value}`}
							onclick={() => chooseMap(map.value)}>{map.label}</button
						>
					{/each}
				</div>
				{#if isTemperature(editor.fieldLayer)}
					<div class="segmented" role="group" aria-label="Season">
						{#each SEASONS as season (season.value)}
							<button
								class:active={editor.fieldLayer === season.value}
								aria-pressed={editor.fieldLayer === season.value}
								data-testid={`season-${season.value}`}
								onclick={() => (editor.fieldLayer = season.value)}>{season.label}</button
							>
						{/each}
					</div>
				{/if}
				{#if editor.fieldLayer === 'sediment'}
					<div class="legend" data-testid="sediment-legend">
						<div class="ramp" style:background={sedimentRamp}></div>
						<div class="ticks">
							{#each SEDIMENT_RAMP as stop (stop.at)}<span>{stop.at} m</span>{/each}
						</div>
						<p class="note">Thickness of the rock laid down again after erosion.</p>
					</div>
				{:else if editor.fieldLayer === 'deltaLand'}
					<p class="note swatch" data-testid="delta-land-legend">
						<span style:background={css(DELTA_LAND_RAMP[1]!)}></span>
						{editor.shownField
							? 'Land rivers built out into the sea.'
							: 'None: deposition is off, or this world has not been generated with it.'}
					</p>
				{/if}
				{#if editor.fieldLayer === 'biomes'}
					<p class="note" data-testid="biome-borders-note">
						{editor.biomesFollowRegions
							? 'Biomes follow region borders.'
							: 'Biomes follow the climate, cell by cell.'}
						Set under Pipeline › Biomes › Biome borders.
					</p>
				{/if}
				<label class="check">
					<input type="checkbox" bind:checked={editor.hillshade} data-testid="hillshade" />
					Shade the relief
				</label>
			</section>

			<section>
				<h3>Regions</h3>
				<div class="segmented" role="group" aria-label="Tint regions by">
					{#each TINTS as tint (tint.value)}
						<button
							class:active={editor.baseLayer === tint.value}
							aria-pressed={editor.baseLayer === tint.value}
							data-testid={`tint-${tint.value}`}
							onclick={() => (editor.baseLayer = tint.value)}>{tint.label}</button
						>
					{/each}
				</div>
				<label class="check">
					<input type="checkbox" bind:checked={editor.showRegions} data-testid="show-regions" />
					Borders and selection
				</label>
			</section>

			<section>
				<h3>On top</h3>
				<div class="checks">
					<label class="check">
						<input
							type="checkbox"
							bind:checked={editor.showCoastline}
							data-testid="show-coastline"
						/>
						Coastline
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showRivers} data-testid="show-rivers" />
						Rivers
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showLakes} data-testid="show-lakes" />
						Lakes
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showContours} data-testid="show-contours" />
						Contours
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showSeaIce} data-testid="show-sea-ice" />
						Sea ice
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showPlates} data-testid="show-plates" />
						Plate boundaries
					</label>
					<label class="check">
						<input
							type="checkbox"
							bind:checked={editor.showIntraplate}
							data-testid="show-intraplate"
						/>
						Hotspots and sutures
					</label>
					<label class="check">
						<input type="checkbox" bind:checked={editor.showAdjacency} />
						Adjacency links
					</label>
				</div>
				{#if editor.showContours}
					<label class="row wide">
						<span>Contours every</span>
						<select bind:value={editor.contourInterval} data-testid="contour-interval">
							{#each CONTOUR_INTERVALS as interval (interval)}
								<option value={interval}>{interval} m</option>
							{/each}
						</select>
					</label>
					<label class="row wide">
						<span>Contour style</span>
						<select bind:value={editor.contourStyle} data-testid="contour-style">
							<option value="plain">Plain</option>
							<option value="illuminated">Illuminated</option>
						</select>
					</label>
					<label class="check">
						<input
							type="checkbox"
							bind:checked={editor.contourLabels}
							data-testid="contour-labels"
						/>
						Contour heights
					</label>
				{/if}
			</section>

			<section>
				<h3>Handles</h3>
				<div class="segmented" role="group" aria-label="Handles to drag">
					{#each HANDLES as handle (handle.value)}
						<button
							class:active={editor.handles === handle.value}
							aria-pressed={editor.handles === handle.value}
							data-testid={`handles-${handle.value}`}
							title={handle.title}
							onclick={() => (editor.handles = handle.value)}>{handle.label}</button
						>
					{/each}
				</div>
			</section>

			<section>
				<h3>Display</h3>
				<div class="segmented" role="group" aria-label="Shape">
					<button
						class:active={!editor.globeView}
						aria-pressed={!editor.globeView}
						data-testid="projection-flat"
						onclick={() => (editor.globeView = false)}>Flat map</button
					>
					<button
						class:active={editor.globeView}
						aria-pressed={editor.globeView}
						data-testid="projection-globe"
						onclick={() => (editor.globeView = true)}>Globe</button
					>
				</div>
				<label class="check">
					<input type="checkbox" bind:checked={editor.terrain3d} data-testid="terrain-3d" />
					3D relief
				</label>
				<label class="row">
					<span>Detail</span>
					<select
						value={editor.geometryDetail}
						onchange={(e) => editor.setGeometryDetail(e.currentTarget.value as GeometryDetail)}
						data-testid="geometry-detail"
						title="How finely coastlines, relief, biomes, rivers and borders are drawn. Finer is smoother and heavier."
					>
						{#each Object.entries(GEOMETRY_DETAIL) as [level, preset] (level)}
							<option value={level}>{preset.label}</option>
						{/each}
						{#if editor.geometryDetail === 'custom'}<option value="custom" disabled>Custom</option
							>{/if}
					</select>
				</label>
			</section>
		</div>
	{/if}
</div>

<style>
	.layers {
		position: absolute;
		top: 0.75rem;
		right: 2rem;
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
