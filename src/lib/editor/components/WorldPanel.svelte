<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import SizePicker from './SizePicker.svelte';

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
			editor.bump(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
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
			editor.bump(`Import failed: ${error instanceof Error ? error.message : String(error)}`);
		}
		input.value = '';
	}
</script>

<section class="panel">
	<h2>World</h2>

	<div class="seed">
		<label for="seed-input">Seed</label>
		<input
			id="seed-input"
			type="text"
			bind:value={seedInput}
			data-testid="seed-input"
			onkeydown={(e) => e.key === 'Enter' && applySeed()}
		/>
		<button
			class="dice"
			title="Generate a world from a random seed"
			aria-label="Generate a world from a random seed"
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
		<span>Size</span>
		<SizePicker testid="world-size" />
	</div>

	<button onclick={applySeed} data-testid="apply-seed" disabled={editor.busy}>
		Generate new world
	</button>
	<p class="help">Discards the current world and runs the whole pipeline on this seed.</p>

	<div class="io">
		<button
			onclick={() => download(() => editor.exportWorld(), '.world')}
			data-testid="export-world"
			disabled={editor.busy}
		>
			Export
		</button>
		<button
			onclick={() => download(() => editor.exportRecipe(), '.recipe.world')}
			data-testid="export-recipe"
			disabled={editor.busy}
			title="Only the seed, parameters and edits: a small file to share, regenerated when it is opened"
		>
			Export recipe
		</button>
		<button onclick={() => fileInput.click()} data-testid="import-world">Import</button>
		<input
			class="hidden"
			type="file"
			accept=".world,.json,application/json"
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
		gap: 0.3rem;
	}
	.io button {
		flex: 1 1 auto;
		padding-inline: 0.4rem;
		white-space: nowrap;
	}
	.hidden {
		display: none;
	}
</style>
