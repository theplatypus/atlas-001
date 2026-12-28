<script lang="ts">
	import { LANGUAGES, language } from '$i18n/language.svelte.js';
	import type { LanguageId } from '$i18n/numbers.js';
	import { editor } from '../stores/editorStore.svelte.js';

	/** The languages of the interface, each named in itself, so that anyone finds theirs. */
	let { testid }: { testid: string } = $props();

	async function choose(event: Event & { currentTarget: HTMLSelectElement }): Promise<void> {
		const select = event.currentTarget;
		try {
			await language.choose(select.value as LanguageId);
		} catch {
			select.value = language.id;
			editor.bump((t) => t.language.failed);
		}
	}
</script>

<select
	value={language.id}
	aria-label={language.text.language.label}
	data-testid={testid}
	onchange={choose}
>
	{#each LANGUAGES as { id, name, flag } (id)}
		<option value={id} lang={id}>{flag} {name}</option>
	{/each}
</select>

<style>
	select {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.22rem 0.3rem;
		font-size: 0.78rem;
	}
</style>
