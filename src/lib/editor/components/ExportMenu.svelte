<script lang="ts">
	import { heightmapGrid } from '$rendering/export/heightBand.js';
	import { HEIGHTMAP_SIZES } from '$rendering/export/heightmap.js';
	import type { HeightmapSize } from '$rendering/export/heightmap.js';
	import { IMAGE_SCALES } from '$rendering/export/mapImage.js';
	import type { ImageScale } from '$rendering/export/mapImage.js';
	import { ARTIFACT_HEIGHT } from '$world/model/types.js';
	import { language } from '$i18n/language.svelte.js';
	import { downloadFile } from '../download.js';
	import { causeOf } from '../errorText.js';
	import { editor } from '../stores/editorStore.svelte.js';

	/** Every way a world leaves the app: its file, its recipe, its map and its terrain. */
	const text = $derived(language.text);
	const said = $derived(text.exportMenu);

	let open = $state(false);
	let root: HTMLDivElement;
	let toggle: HTMLButtonElement;
	let scale = $state<ImageScale>(2);
	let size = $state<HeightmapSize>(2048);
	let flattenSea = $state(false);

	const { exports } = editor;
	/** Between runs, once there is a world on the map, one at a time. */
	const drawable = $derived(
		exports.map !== null && !exports.job && editor.hasWorld && !editor.busy && !editor.opening
	);

	function close(): void {
		open = false;
		toggle.focus();
	}

	async function download(
		encode: () => Promise<Uint8Array<ArrayBuffer>>,
		extension: string
	): Promise<void> {
		close();
		const name = `${editor.world.metadata.id}${extension}`;
		try {
			downloadFile(name, [await encode()], 'application/octet-stream');
		} catch (error) {
			editor.bump((t) => t.errors.exportFailed(causeOf(error)));
		}
	}

	function saveImage(): void {
		close();
		void exports.saveImage(scale);
	}

	function saveHeightmap(): void {
		close();
		void exports.saveHeightmap(size, flattenSea);
	}

	/** Escape is the menu's while it is open: the map would let go of its selection. */
	function onKeyDown(event: KeyboardEvent): void {
		if (event.key !== 'Escape' || !open) return;
		event.stopPropagation();
		close();
	}
</script>

<svelte:window
	onpointerdown={(event) => {
		if (open && !root.contains(event.target as Node)) open = false;
	}}
/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="export" bind:this={root} onkeydown={onKeyDown}>
	<button
		class="toggle"
		bind:this={toggle}
		data-testid="export-toggle"
		aria-expanded={open}
		aria-controls="export-menu"
		onclick={() => (open = !open)}
	>
		{said.title}
		<span aria-hidden="true">{open ? '▴' : '▾'}</span>
	</button>

	{#if open}
		<div
			class="menu"
			id="export-menu"
			data-testid="export-menu"
			role="group"
			aria-label={said.title}
		>
			<div class="row">
				<button
					onclick={() => download(() => editor.exportWorld(), '.world')}
					data-testid="export-world"
					disabled={editor.busy}
				>
					{said.world}
				</button>
				<button
					onclick={() => download(() => editor.exportRecipe(), '.recipe.world')}
					data-testid="export-recipe"
					disabled={editor.busy}
					title={said.recipeHint}
				>
					{said.recipe}
				</button>
			</div>

			<div class="row">
				<button onclick={saveImage} data-testid="export-image" disabled={!drawable}>
					{said.image}
				</button>
				<select bind:value={scale} aria-label={said.imageScale} data-testid="image-scale">
					{#each IMAGE_SCALES as times (times)}
						<option value={times}>{said.times(times)}</option>
					{/each}
				</select>
			</div>
			<p>{said.imageHint}</p>

			<div class="row">
				<button
					onclick={saveHeightmap}
					data-testid="export-heightmap"
					disabled={!drawable || editor.stateOf(ARTIFACT_HEIGHT) === 'missing'}
				>
					{said.heightmap}
				</button>
				<select bind:value={size} aria-label={said.heightmapSize} data-testid="heightmap-size">
					{#each HEIGHTMAP_SIZES as longer (longer)}
						{@const { width, height } = heightmapGrid(editor.extent, longer)}
						<option value={longer}>{said.pixels(width, height)}</option>
					{/each}
				</select>
			</div>
			<label>
				<input type="checkbox" bind:checked={flattenSea} data-testid="flatten-sea" />
				{said.flattenSea}
			</label>
			<p>{said.heightmapHint}</p>
		</div>
	{/if}
</div>

{#if exports.job}
	<div class="job" data-testid="export-job">
		{#if exports.job.kind === 'heightmap'}
			<span>{said.makingHeightmap}</span>
			<progress value={exports.job.share} aria-label={said.makingHeightmap}></progress>
			<button onclick={() => exports.cancel()} data-testid="cancel-heightmap">{said.cancel}</button>
		{:else}
			<span>{said.makingImage}</span>
			<progress aria-label={said.makingImage}></progress>
		{/if}
	</div>
{/if}

<style>
	.export {
		display: contents;
	}
	.toggle {
		flex: 1 1 auto;
	}
	/* Under the row the menu's button is in, across the panel. */
	.menu,
	.job {
		order: 1;
		flex: 1 0 100%;
		box-sizing: border-box;
	}
	.menu {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		padding: 0.5rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 4px;
		font-size: 0.78rem;
	}
	.menu button {
		background: var(--surface-2);
	}
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.4rem;
	}
	select {
		min-width: 0;
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.22rem 0.3rem;
		font-size: 0.78rem;
	}
	label {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}
	label input {
		margin: 0;
	}
	p {
		margin: -0.15rem 0 0.2rem;
		font-size: 0.7rem;
		line-height: 1.4;
		color: var(--muted);
	}
	.job {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.74rem;
		color: var(--muted);
	}
	progress {
		flex: 1 1 4rem;
		min-width: 0;
	}
</style>
