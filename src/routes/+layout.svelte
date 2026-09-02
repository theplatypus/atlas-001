<script lang="ts">
	let { children } = $props();
</script>

<svelte:head>
	<title>atlas-001</title>
</svelte:head>

{@render children()}

<style>
	:global(:root) {
		--bg: #0a0f1a;
		--surface: #131c2c;
		--surface-2: #0f1725;
		--border: #2a3a53;
		--text: #e6edf6;
		--muted: #8fa2bd;
		color-scheme: dark;
	}
	:global(html, body) {
		margin: 0;
		height: 100%;
		background: var(--bg);
		color: var(--text);
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
		font-size: 14px;
	}
	:global(button) {
		background: var(--surface);
		border: 1px solid var(--border);
		color: var(--text);
		padding: 0.35rem 0.6rem;
		border-radius: 4px;
		cursor: pointer;
		font-size: 0.78rem;
	}
	:global(button:hover:not(:disabled)) {
		background: #1b2740;
	}
	:global(button:disabled) {
		opacity: 0.5;
		cursor: default;
	}
	:global(input[type='text'], input[type='number']) {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.25rem 0.35rem;
		font-size: 0.78rem;
		width: 100%;
		box-sizing: border-box;
	}
</style>
