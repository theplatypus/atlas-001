<script lang="ts">
	import MapView from '$editor/components/MapView.svelte';
	import PipelinePanel from '$editor/components/PipelinePanel.svelte';
	import GraphInspector from '$editor/components/GraphInspector.svelte';
	import WorldPanel from '$editor/components/WorldPanel.svelte';
	import { editor } from '$editor/stores/editorStore.svelte.js';
</script>

<div class="app">
	<aside class="left">
		<WorldPanel />
		<hr />
		<PipelinePanel />
	</aside>

	<main>
		<MapView />
		<p class="status" data-testid="status">{editor.message}</p>
	</main>

	<aside class="right">
		<GraphInspector />
	</aside>
</div>

<style>
	.app {
		display: grid;
		grid-template-columns: 20rem 1fr 22rem;
		height: 100vh;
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
	main {
		position: relative;
	}
	.status {
		position: absolute;
		left: 0.75rem;
		bottom: 0.75rem;
		margin: 0;
		padding: 0.35rem 0.6rem;
		background: rgba(10, 15, 26, 0.85);
		border: 1px solid var(--border);
		border-radius: 4px;
		font-size: 0.76rem;
		color: var(--muted);
		max-width: 60%;
	}
</style>
