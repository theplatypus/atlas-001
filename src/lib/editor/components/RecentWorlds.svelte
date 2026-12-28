<script lang="ts">
	import { tick } from 'svelte';
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';
	import { describeSaved } from '../storage/describeSaved.js';
	import type { SavedWorld } from '../storage/savedWorlds.js';

	/** Worlds saved in this browser: a click opens one, and each can be removed. */
	let { worlds }: { worlds: SavedWorld[] } = $props();

	const said = $derived(language.text.savedWorlds);
	let list: HTMLUListElement | undefined = $state();

	async function remove(key: string, index: number): Promise<void> {
		await editor.keeper.remove(key);
		await tick();
		// The button pressed is gone: the keyboard goes on from the next one.
		const buttons = list?.querySelectorAll<HTMLButtonElement>('.remove');
		buttons?.[Math.min(index, buttons.length - 1)]?.focus();
	}
</script>

<ul bind:this={list} data-testid="recent-worlds">
	{#each worlds as world, index (world.key)}
		{@const current = world.key === editor.keeper.currentKey}
		<li>
			<button
				class="open"
				disabled={editor.opening}
				aria-current={current ? 'true' : undefined}
				title={current ? said.onMap : said.open(world.seed)}
				onclick={() => editor.openSaved(world.key)}
				data-testid="recent-world"
			>
				<span class="seed">{world.seed}</span>
				<small>{current ? `${said.onMap} · ` : ''}{describeSaved(language.text, world)}</small>
			</button>
			<button
				class="remove"
				title={said.remove}
				aria-label={said.removeWorld(world.seed)}
				onclick={() => remove(world.key, index)}
				data-testid="remove-world"
			>
				×
			</button>
		</li>
	{/each}
</ul>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		/* About four worlds: ten would push the parameters off the panel. */
		max-height: 11rem;
		overflow-y: auto;
	}
	li {
		display: flex;
		gap: 0.25rem;
	}
	.open {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		text-align: left;
	}
	.open[aria-current] {
		border-color: #5d86bd;
	}
	.seed {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	small {
		font-size: 0.68rem;
		color: var(--muted);
	}
	.remove {
		color: var(--muted);
	}
</style>
