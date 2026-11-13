<script lang="ts">
	import { GEOMETRY_DETAIL } from '../geometryDetail.js';
	import type { GeometryDetail } from '../geometryDetail.js';
	import { editor } from '../stores/editorStore.svelte.js';
	import { WORLD_PRESETS } from '$world/model/world.js';

	let seedInput = $state(editor.seed);
	let fileInput: HTMLInputElement;

	function applySeed(): void {
		const seed = seedInput.trim();
		if (seed.length === 0) return;
		editor.setSeed(seed);
	}

	function exportWorld(): void {
		const blob = new Blob([editor.exportJson()], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = `${editor.world.metadata.id}.world.json`;
		anchor.click();
		URL.revokeObjectURL(url);
	}

	async function importWorld(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			editor.importJson(await file.text());
			seedInput = editor.seed;
		} catch (error) {
			editor.bump(`Import failed: ${error instanceof Error ? error.message : String(error)}`);
		}
		input.value = '';
	}
</script>

<section class="panel">
	<h2>World</h2>

	<label class="seed">
		<span>Seed</span>
		<input
			type="text"
			bind:value={seedInput}
			data-testid="seed-input"
			onkeydown={(e) => e.key === 'Enter' && applySeed()}
		/>
	</label>
	<label class="choice">
		<span>Size</span>
		<select bind:value={editor.worldPreset} data-testid="world-size">
			{#each WORLD_PRESETS as preset (preset.id)}
				<option value={preset.id}>{preset.label}</option>
			{/each}
		</select>
	</label>

	<button onclick={applySeed} data-testid="apply-seed" disabled={editor.busy}>
		Generate new world
	</button>
	<p class="help">Discards the current world and runs the whole pipeline on this seed.</p>

	<h2 class="section">View</h2>

	<label class="choice">
		<span>Regions</span>
		<select bind:value={editor.baseLayer} data-testid="base-layer">
			<option value="plain">None (borders only)</option>
			<option value="land">Land / ocean</option>
			<option value="biome">Biomes</option>
			<option value="plate">Plates</option>
			<option value="debug">Debug colours</option>
		</select>
	</label>

	<label class="choice">
		<span>Field</span>
		<select bind:value={editor.fieldLayer} data-testid="field-layer">
			<option value="elevation">Elevation</option>
			<option value="temperature">Temperature (annual)</option>
			<option value="summer">Temperature (warmest month)</option>
			<option value="winter">Temperature (coldest month)</option>
			<option value="growingSeason">Growing season</option>
			<option value="moisture">Moisture</option>
			<option value="biomes">Biomes</option>
			<option value="tectonics">Tectonic uplift</option>
			<option value="none">None</option>
		</select>
	</label>

	{#if editor.fieldLayer === 'biomes'}
		<label class="choice">
			<span>Biome shapes</span>
			<select bind:value={editor.biomeShapes} data-testid="biome-shapes">
				<option value="regions">Follow regions</option>
				<option value="climate">From climate (cell by cell)</option>
			</select>
		</label>
	{/if}

	<label class="choice">
		<span>Detail</span>
		<select
			value={editor.geometryDetail}
			onchange={(e) => editor.setGeometryDetail(e.currentTarget.value as GeometryDetail)}
			data-testid="geometry-detail"
		>
			{#each Object.entries(GEOMETRY_DETAIL) as [level, preset] (level)}
				<option value={level}>{preset.label}</option>
			{/each}
			{#if editor.geometryDetail === 'custom'}<option value="custom" disabled>Custom</option>{/if}
		</select>
	</label>
	<p class="help">
		How finely coastlines, relief, biomes, rivers and borders are drawn. Finer is smoother and
		heavier.
	</p>

	<label class="choice">
		<span>Shape</span>
		<select bind:value={editor.globeView} data-testid="projection">
			<option value={false}>Flat map</option>
			<option value={true}>Globe</option>
		</select>
	</label>

	<div class="toggles">
		<label><input type="checkbox" bind:checked={editor.hillshade} /> Hillshade</label>
		<label>
			<input type="checkbox" bind:checked={editor.showControlPoints} data-testid="show-points" />
			Control points
		</label>
		<label>
			<input type="checkbox" bind:checked={editor.showRegions} data-testid="show-regions" /> Regions
		</label>
		<label>
			<input type="checkbox" bind:checked={editor.showRivers} data-testid="show-rivers" /> Rivers
		</label>
		<label>
			<input type="checkbox" bind:checked={editor.showCoastline} data-testid="show-coastline" /> Coastline
		</label>
		<label>
			<input type="checkbox" bind:checked={editor.showContours} data-testid="show-contours" /> Contours
		</label>
		<label>
			<input type="checkbox" bind:checked={editor.showPlates} data-testid="show-plates" /> Plate boundaries
		</label>
		<label><input type="checkbox" bind:checked={editor.showAdjacency} /> Adjacency links</label>
	</div>

	<div class="io">
		<button onclick={exportWorld} data-testid="export-world">Export</button>
		<button onclick={() => fileInput.click()} data-testid="import-world">Import</button>
		<input
			class="hidden"
			type="file"
			accept="application/json,.json"
			bind:this={fileInput}
			onchange={importWorld}
			data-testid="import-file"
		/>
	</div>
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}
	h2 {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		margin: 0;
		color: var(--muted);
	}
	.seed {
		display: grid;
		grid-template-columns: 2.6rem 1fr;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.78rem;
	}
	.help {
		margin: -0.2rem 0 0.2rem;
		font-size: 0.7rem;
		color: var(--muted);
	}
	.section {
		margin-top: 0.35rem;
	}
	.choice {
		display: grid;
		grid-template-columns: 3.4rem 1fr;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.78rem;
	}
	.choice select {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.22rem 0.3rem;
		font-size: 0.78rem;
		width: 100%;
	}
	.toggles {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.toggles label {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.io {
		display: flex;
		gap: 0.3rem;
	}
	.io button {
		flex: 1;
	}
	.hidden {
		display: none;
	}
</style>
