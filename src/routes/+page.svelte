<script lang="ts">
	import MapLayers from '$editor/components/MapLayers.svelte';
	import MapView from '$editor/components/MapView.svelte';
	import PreferencesMenu from '$editor/components/PreferencesMenu.svelte';
	import UndoButtons from '$editor/components/UndoButtons.svelte';
	import Welcome from '$editor/components/Welcome.svelte';
	import WorldPlaceholder from '$editor/components/WorldPlaceholder.svelte';
	import ParameterPanel from '$editor/components/ParameterPanel.svelte';
	import PipelineStrip from '$editor/components/PipelineStrip.svelte';
	import GenerationProgress from '$editor/components/GenerationProgress.svelte';
	import GraphInspector from '$editor/components/GraphInspector.svelte';
	import WorldPanel from '$editor/components/WorldPanel.svelte';
	import WikiModal from '$editor/components/WikiModal.svelte';
	import { editor } from '$editor/stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';
	import { onMount } from 'svelte';

	/**
	 * Both panels are heavy, and with fixed widths they squeezed the map down to
	 * a sliver on a narrow window - the map would disappear entirely below about
	 * 1100px. They collapse instead, and start collapsed when there is not enough
	 * room for all three columns.
	 */
	const said = $derived(language.text.page);
	const saved = $derived(language.text.savedWorlds);
	let leftOpen = $state(true);
	let rightOpen = $state(true);

	const previous = $derived(editor.keeper.previous);

	onMount(() => {
		void editor.keepWorlds();
		if (window.innerWidth < 1100) {
			leftOpen = false;
			rightOpen = false;
		}
	});
</script>

<!-- Another tab may have saved a world since this one was last looked at. -->
<svelte:window
	onfocus={() => editor.keeper.refresh()}
	onbeforeunload={(event) => {
		if (editor.keeper.atRisk) event.preventDefault();
	}}
/>

<div class="app" class:left-closed={!leftOpen} class:right-closed={!rightOpen}>
	<aside class="left" aria-hidden={!leftOpen}>
		<WorldPanel />
		<hr />
		<ParameterPanel />
		<hr />
		<PipelineStrip />
	</aside>

	<main>
		<MapView />
		<WorldPlaceholder />
		<GenerationProgress />
		<UndoButtons />
		<MapLayers />
		<PreferencesMenu />
		<Welcome />
		<button
			class="handle handle-left"
			data-testid="toggle-left-panel"
			aria-expanded={leftOpen}
			title={leftOpen ? said.hideLeft : said.showLeft}
			onclick={() => (leftOpen = !leftOpen)}
		>
			{leftOpen ? '‹' : '›'}
		</button>
		<button
			class="handle handle-right"
			data-testid="toggle-right-panel"
			aria-expanded={rightOpen}
			title={rightOpen ? said.hideRight : said.showRight}
			onclick={() => (rightOpen = !rightOpen)}
		>
			{rightOpen ? '›' : '‹'}
		</button>
		<div class="status">
			<p data-testid="status">{editor.message}</p>
			{#if previous}
				<p class="previous" data-testid="previous-world">
					{saved.kept(previous.seed)}
					<button
						disabled={editor.opening}
						onclick={() => editor.openSaved(previous.key)}
						data-testid="previous-world-back"
					>
						{saved.goBack}
					</button>
				</p>
			{/if}
		</div>
	</main>

	<aside class="right" aria-hidden={!rightOpen}>
		<GraphInspector />
	</aside>
</div>

<WikiModal />

<style>
	.app {
		display: grid;
		/* Panels give way to the map as the window narrows, rather than holding a
		   fixed width and starving it. */
		grid-template-columns:
			clamp(15rem, 21vw, 20rem)
			minmax(0, 1fr)
			clamp(15rem, 23vw, 22rem);
		height: 100vh;
		/* Without what a phone's browser lays over the bottom of the page. */
		height: 100dvh;
	}
	aside {
		background: var(--surface-2);
		border-right: 1px solid var(--border);
		padding: 0.9rem;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 0.8rem;
	}
	aside.right {
		border-right: none;
		border-left: 1px solid var(--border);
	}
	hr {
		border: none;
		border-top: 1px solid var(--border);
		margin: 0;
		width: 100%;
	}
	.app.left-closed {
		grid-template-columns: 0 minmax(0, 1fr) clamp(15rem, 23vw, 22rem);
	}
	.app.right-closed {
		grid-template-columns: clamp(15rem, 21vw, 20rem) minmax(0, 1fr) 0;
	}
	.app.left-closed.right-closed {
		grid-template-columns: 0 minmax(0, 1fr) 0;
	}
	.app.left-closed > .left,
	.app.right-closed > .right {
		padding: 0;
		border: none;
		overflow: hidden;
	}
	main {
		position: relative;
	}
	.handle {
		position: absolute;
		top: 0.75rem;
		z-index: 2;
		width: 1.25rem;
		height: 2.25rem;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(10, 15, 26, 0.85);
		border: 1px solid var(--border);
		color: var(--muted);
		font-size: 0.9rem;
		line-height: 1;
	}
	.handle:hover {
		color: var(--text);
	}
	.handle-left {
		left: 0;
		border-left: none;
		border-radius: 0 4px 4px 0;
	}
	.handle-right {
		right: 0;
		border-right: none;
		border-radius: 4px 0 0 4px;
	}
	.status {
		position: absolute;
		left: 0.75rem;
		bottom: 0.75rem;
		padding: 0.35rem 0.6rem;
		background: rgba(10, 15, 26, 0.85);
		border: 1px solid var(--border);
		border-radius: 4px;
		font-size: 0.76rem;
		color: var(--muted);
		max-width: 60%;
	}
	.status p {
		margin: 0;
	}
	.status .previous {
		margin-top: 0.3rem;
	}
	.previous button {
		margin-left: 0.3rem;
		padding: 0.15rem 0.45rem;
		font-size: inherit;
	}
</style>
