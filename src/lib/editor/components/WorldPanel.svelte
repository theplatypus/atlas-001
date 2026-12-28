<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { causeOf, importError } from '../errorText.js';
	import { language } from '$i18n/language.svelte.js';
	import RecentWorlds from './RecentWorlds.svelte';
	import SizePicker from './SizePicker.svelte';

	const said = $derived(language.text.worldPanel);
	const saved = $derived(language.text.savedWorlds);
	const saveState = $derived(
		editor.keeper.failed && editor.keeper.state !== 'saved'
			? saved.cannotSave
			: saved.states[editor.keeper.state]
	);

	let seedInput = $state(editor.seed);
	let fileInput: HTMLInputElement;
	// The field shows the seed of the world on the map, however it got there -
	// typed here, picked at random, or imported - but only when that changes,
	// so a seed half typed is not overwritten by an unrelated edit.
	let shownSeed = editor.seed;
	$effect(() => {
		const seed = editor.seed;
		if (seed === shownSeed) return;
		shownSeed = seed;
		seedInput = seed;
	});

	function applySeed(): void {
		const seed = seedInput.trim();
		if (seed.length === 0) return;
		editor.setSeed(seed);
	}

	async function download(
		encode: () => Promise<Uint8Array<ArrayBuffer>>,
		extension: string
	): Promise<void> {
		const name = `${editor.world.metadata.id}${extension}`;
		try {
			const blob = new Blob([await encode()], { type: 'application/octet-stream' });
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement('a');
			anchor.href = url;
			anchor.download = name;
			anchor.click();
			URL.revokeObjectURL(url);
		} catch (error) {
			editor.bump((t) => t.errors.exportFailed(causeOf(error)));
		}
	}

	async function importWorld(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			await editor.importWorld(new Uint8Array(await file.arrayBuffer()));
			seedInput = editor.seed;
		} catch (error) {
			editor.bump((t) => t.errors.importFailed(importError(t, error)));
		}
		input.value = '';
	}
</script>

<section class="panel">
	<h2>{said.title}</h2>

	<div class="seed">
		<label for="seed-input">{said.seed}</label>
		<input
			id="seed-input"
			type="text"
			bind:value={seedInput}
			data-testid="seed-input"
			onkeydown={(e) => e.key === 'Enter' && applySeed()}
		/>
		<button
			class="dice"
			title={said.random}
			aria-label={said.random}
			data-testid="random-seed"
			disabled={editor.busy}
			onclick={() => editor.generateRandomWorld()}
		>
			<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
				<rect
					x="1.5"
					y="1.5"
					width="13"
					height="13"
					rx="2.5"
					fill="none"
					stroke="currentColor"
					stroke-width="1.3"
				/>
				<circle cx="5" cy="5" r="1.2" fill="currentColor" />
				<circle cx="11" cy="5" r="1.2" fill="currentColor" />
				<circle cx="8" cy="8" r="1.2" fill="currentColor" />
				<circle cx="5" cy="11" r="1.2" fill="currentColor" />
				<circle cx="11" cy="11" r="1.2" fill="currentColor" />
			</svg>
		</button>
	</div>
	<div class="choice size">
		<span>{said.size}</span>
		<SizePicker testid="world-size" />
	</div>

	<button onclick={applySeed} data-testid="apply-seed" disabled={editor.busy}>
		{said.generate}
	</button>
	<p class="help">{editor.keeper.failed ? said.help : `${said.help} ${said.helpKept}`}</p>

	<div class="io">
		<button
			onclick={() => download(() => editor.exportWorld(), '.world')}
			data-testid="export-world"
			disabled={editor.busy}
		>
			{said.export}
		</button>
		<button
			onclick={() => download(() => editor.exportRecipe(), '.recipe.world')}
			data-testid="export-recipe"
			disabled={editor.busy}
			title={said.recipeHint}
		>
			{said.exportRecipe}
		</button>
		<button onclick={() => fileInput.click()} data-testid="import-world">{said.import}</button>
		<input
			class="hidden"
			type="file"
			accept=".world,.json,application/json"
			bind:this={fileInput}
			onchange={importWorld}
			data-testid="import-file"
		/>
	</div>

	{#if editor.keeper.recents.length > 0 || editor.hasWorld}
		<div class="recent">
			<h3>{saved.recent}</h3>
			{#if editor.hasWorld}
				<span data-testid="save-state" data-state={editor.keeper.state}>{saveState}</span>
			{/if}
		</div>
		<RecentWorlds worlds={editor.keeper.recents} />
	{/if}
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
		grid-template-columns: 2.6rem 1fr auto;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.78rem;
	}
	.dice {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.25rem 0.4rem;
	}
	.help {
		margin: -0.2rem 0 0.2rem;
		font-size: 0.7rem;
		color: var(--muted);
	}
	.choice {
		display: grid;
		grid-template-columns: 3.4rem 1fr;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.78rem;
	}
	.choice.size {
		align-items: start;
	}
	.choice.size > span {
		padding-top: 0.25rem;
	}
	.io {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.io button {
		flex: 1 1 auto;
		padding-inline: 0.4rem;
		white-space: nowrap;
	}
	.recent {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		margin-top: 0.3rem;
		font-size: 0.7rem;
		color: var(--muted);
	}
	h3 {
		margin: 0;
		font-size: 0.78rem;
		font-weight: 600;
	}
	.hidden {
		display: none;
	}
</style>
