<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';
	import GridPicker from './GridPicker.svelte';
	import LanguagePicker from './LanguagePicker.svelte';
	import RecentWorlds from './RecentWorlds.svelte';
	import SizePicker from './SizePicker.svelte';
	import { MOST_CELLS_WHEN_SHORT } from '../suggestedGrid.js';
	import { describeSaved } from '../storage/describeSaved.js';
	import { ARTIFACT_CONTROL_POINTS } from '$world/model/types.js';

	/**
	 * The first thing a visitor sees: an empty map, and one button that fills
	 * it, or the last world to go on with. Shown until there is a world -
	 * generated, imported or opened - and never again after. It waits until the
	 * saved worlds are known, so that nothing moves under the cursor.
	 */
	const empty = $derived(
		editor.stateOf(ARTIFACT_CONTROL_POINTS) === 'missing' && !editor.busy && editor.keeper.ready
	);
	const last = $derived(editor.keeper.recents[0]);
	const said = $derived(language.text.welcome);
	const saved = $derived(language.text.savedWorlds);
</script>

{#if empty}
	<div class="welcome" data-testid="welcome" role="dialog" aria-labelledby="welcome-title">
		<div class="language"><LanguagePicker testid="welcome-language" /></div>
		<h1 id="welcome-title">atlas-001</h1>
		<p>{said.intro}</p>
		{#if editor.crash}
			<p class="crash" role="status" data-testid="welcome-crash">
				{editor.crash.cells > MOST_CELLS_WHEN_SHORT ? said.crashed : said.crashedCoarse}
			</p>
		{/if}
		{#if last}
			<button
				class="primary continue"
				disabled={editor.opening}
				onclick={() => editor.openSaved(last.key)}
				data-testid="welcome-continue"
			>
				{saved.continue}
				<small>{last.seed} · {describeSaved(language.text, last)}</small>
			</button>
			{#if editor.keeper.recents.length > 1}
				<details>
					<summary>{saved.others}</summary>
					<RecentWorlds worlds={editor.keeper.recents.slice(1)} />
				</details>
			{/if}
			<hr />
		{/if}
		<div class="size">
			<span>{said.size}</span>
			<SizePicker testid="welcome-size" />
			<label for="welcome-grid">{language.text.grid.label}</label>
			<GridPicker testid="welcome-grid" />
		</div>
		<button
			class:primary={!last}
			onclick={() => editor.generateRandomWorld()}
			data-testid="welcome-generate"
		>
			{said.generate}
		</button>
		<p class="hint">{said.hint}</p>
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
		max-height: calc(100% - 2rem);
		overflow-y: auto;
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
	.language {
		align-self: flex-end;
		margin: -0.6rem -0.7rem 0 0;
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
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: start;
		gap: 0.5rem;
		text-align: left;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.crash {
		padding: 0.5rem 0.7rem;
		text-align: left;
		color: inherit;
		border: 1px solid #b0884a;
		border-radius: 4px;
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
	.continue {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.continue small {
		font-size: 0.72rem;
		font-weight: 400;
		overflow-wrap: anywhere;
	}
	details {
		text-align: left;
		font-size: 0.78rem;
		color: var(--muted);
	}
	summary {
		cursor: pointer;
		margin-bottom: 0.4rem;
	}
	hr {
		width: 100%;
		margin: 0;
		border: none;
		border-top: 1px solid var(--border);
	}
	.hint {
		font-size: 0.72rem;
	}
</style>
