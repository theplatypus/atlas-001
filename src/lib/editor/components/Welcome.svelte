<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { WORLD_PRESETS } from '$world/model/world.js';
	import { ARTIFACT_CONTROL_POINTS } from '$world/model/types.js';

	/**
	 * The first thing a visitor sees: an empty map, and one button that fills
	 * it. Shown until there is a world - generated, or imported - and never
	 * again after.
	 */
	const empty = $derived(editor.stateOf(ARTIFACT_CONTROL_POINTS) === 'missing' && !editor.busy);
</script>

{#if empty}
	<div class="welcome" data-testid="welcome" role="dialog" aria-labelledby="welcome-title">
		<h1 id="welcome-title">atlas-001</h1>
		<p>
			Continents, plates, mountains, climate, rivers and biomes, generated from a seed and editable
			as you go.
		</p>
		<label class="size">
			<span>Size</span>
			<select bind:value={editor.worldPreset} data-testid="welcome-size">
				{#each WORLD_PRESETS as preset (preset.id)}
					<option value={preset.id}>{preset.label}</option>
				{/each}
			</select>
		</label>
		<button
			class="primary"
			onclick={() => editor.generateRandomWorld()}
			data-testid="welcome-generate"
		>
			Generate a world
		</button>
		<p class="hint">From a random seed. To pick your own, use the World panel.</p>
	</div>
{/if}

<style>
	.welcome {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		z-index: 4;
		width: min(22rem, calc(100% - 2rem));
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
		padding: 1.4rem 1.5rem 1.2rem;
		background: rgba(14, 21, 34, 0.96);
		border: 1px solid var(--border);
		border-radius: 8px;
		box-shadow: 0 12px 40px rgb(0 0 0 / 0.5);
		text-align: center;
	}
	h1 {
		margin: 0;
		font-size: 1.2rem;
		font-weight: 600;
		letter-spacing: 0.02em;
	}
	p {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.45;
		color: var(--muted);
	}
	.size {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.size select {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 4px;
		padding: 0.25rem 0.4rem;
		font-size: 0.8rem;
	}
	.primary {
		padding: 0.6rem 1rem;
		font-size: 0.9rem;
		font-weight: 600;
		background: #2b5b93;
		border-color: #5d86bd;
		color: #fff;
	}
	.primary:hover:not(:disabled) {
		background: #356cab;
	}
	.hint {
		font-size: 0.72rem;
	}
</style>
