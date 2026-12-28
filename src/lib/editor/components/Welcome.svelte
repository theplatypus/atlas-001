<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';
	import LanguagePicker from './LanguagePicker.svelte';
	import SizePicker from './SizePicker.svelte';
	import { ARTIFACT_CONTROL_POINTS } from '$world/model/types.js';

	/**
	 * The first thing a visitor sees: an empty map, and one button that fills
	 * it. Shown until there is a world - generated, or imported - and never
	 * again after.
	 */
	const empty = $derived(editor.stateOf(ARTIFACT_CONTROL_POINTS) === 'missing' && !editor.busy);
	const said = $derived(language.text.welcome);
</script>

{#if empty}
	<div class="welcome" data-testid="welcome" role="dialog" aria-labelledby="welcome-title">
		<div class="language"><LanguagePicker testid="welcome-language" /></div>
		<h1 id="welcome-title">atlas-001</h1>
		<p>{said.intro}</p>
		<div class="size">
			<span>{said.size}</span>
			<SizePicker testid="welcome-size" />
		</div>
		<button
			class="primary"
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
