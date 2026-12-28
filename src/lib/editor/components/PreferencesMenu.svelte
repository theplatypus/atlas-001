<script lang="ts">
	import { GEOMETRY_DETAIL } from '../geometryDetail.js';
	import type { GeometryDetail } from '../geometryDetail.js';
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';
	import LanguagePicker from './LanguagePicker.svelte';

	/**
	 * What belongs to the user and their computer rather than to a world: the
	 * language, and how finely the map is drawn. Both are kept in the browser.
	 */
	let open = $state(false);
	let root: HTMLDivElement;

	const text = $derived(language.text);
	const said = $derived(text.preferences);

	function closeOutside(event: PointerEvent): void {
		if (open && root && !root.contains(event.target as Node)) open = false;
	}
</script>

<svelte:window
	onkeydown={(e) => e.key === 'Escape' && (open = false)}
	onpointerdown={closeOutside}
/>

<div class="preferences" class:open bind:this={root}>
	<button
		class="toggle"
		data-testid="preferences-toggle"
		aria-expanded={open}
		aria-controls="preferences"
		aria-label={said.title}
		title={said.title}
		onclick={() => (open = !open)}
	>
		<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
			<path
				d="M8 1v2.2M8 12.8V15M1 8h2.2M12.8 8H15M3.05 3.05l1.56 1.56M11.39 11.39l1.56 1.56M3.05 12.95l1.56-1.56M11.39 4.61l1.56-1.56"
				stroke="currentColor"
				stroke-width="2.2"
			/>
			<circle cx="8" cy="8" r="3.9" fill="none" stroke="currentColor" stroke-width="2.4" />
		</svg>
	</button>

	{#if open}
		<div
			class="menu"
			id="preferences"
			data-testid="preferences-menu"
			role="group"
			aria-label={said.title}
		>
			<h3>{said.title}</h3>
			<div class="row">
				<span>{text.language.label}</span>
				<LanguagePicker testid="language" />
			</div>
			<label class="row">
				<span>{said.detail}</span>
				<select
					value={editor.geometryDetail}
					onchange={(e) => editor.preferDetail(e.currentTarget.value as GeometryDetail)}
					data-testid="geometry-detail"
				>
					{#each Object.keys(GEOMETRY_DETAIL) as GeometryDetail[] as level (level)}
						<option value={level}>{text.detail[level]}</option>
					{/each}
					{#if editor.geometryDetail === 'custom'}<option value="custom" disabled
							>{text.detail.custom}</option
						>{/if}
				</select>
			</label>
			<p>{said.detailHint}</p>
		</div>
	{/if}
</div>

<style>
	.preferences {
		position: absolute;
		top: 0.75rem;
		right: 2rem;
		z-index: 3;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.35rem;
		font-size: 0.78rem;
		/* Open, its box reaches over the layers button, which must stay in reach. */
		pointer-events: none;
	}
	.preferences > * {
		pointer-events: auto;
	}
	.preferences.open {
		z-index: 5;
	}
	.toggle {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 2.1rem;
		height: 1.85rem;
		padding: 0;
		background: rgba(10, 15, 26, 0.9);
		box-shadow: 0 2px 10px rgb(0 0 0 / 0.35);
	}
	.open .toggle {
		border-color: #4a6a94;
	}
	.menu {
		width: 17rem;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		background: rgba(12, 18, 30, 0.96);
		border: 1px solid var(--border);
		border-radius: 6px;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.45);
		padding: 0.75rem 0.7rem;
	}
	h3 {
		margin: 0;
		font-size: 0.68rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.row {
		display: grid;
		grid-template-columns: 6.5rem 1fr;
		align-items: center;
		gap: 0.4rem;
	}
	.row select {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.22rem 0.3rem;
		font-size: 0.78rem;
	}
	p {
		margin: 0;
		font-size: 0.7rem;
		line-height: 1.4;
		color: var(--muted);
	}
</style>
