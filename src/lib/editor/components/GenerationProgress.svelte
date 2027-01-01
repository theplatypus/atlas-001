<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';

	/**
	 * How far the world being made is: the stage under way, and roughly how much
	 * of the work is behind it. An edit that regenerates in an instant never
	 * shows it.
	 */
	const text = $derived(language.text);
	const progress = $derived(editor.progress);
	const percent = $derived(Math.round((progress?.share ?? 0) * 100));
</script>

{#if progress}
	<div class="progress" data-testid="generation-progress">
		<p>
			<span data-testid="generation-stage">{text.world.stages[progress.step]!.label}</span>
			<span class="share">{text.numbers.write('percent', percent)}</span>
		</p>
		<div
			class="track"
			role="progressbar"
			aria-label={text.pipeline.progress}
			aria-valuemin="0"
			aria-valuemax="100"
			aria-valuenow={percent}
		>
			<div class="bar" style:transform={`scaleX(${progress.share})`}></div>
		</div>
	</div>
{/if}

<style>
	.progress {
		position: absolute;
		left: 50%;
		/* Above the status line, which can take two rows. */
		bottom: 5rem;
		z-index: 3;
		width: min(18rem, calc(100% - 2rem));
		box-sizing: border-box;
		transform: translateX(-50%);
		padding: 0.5rem 0.7rem 0.6rem;
		background: rgba(10, 15, 26, 0.85);
		border: 1px solid var(--border);
		border-radius: 4px;
		font-size: 0.8rem;
		pointer-events: none;
		animation: appear 200ms 400ms both;
	}
	p {
		display: flex;
		justify-content: space-between;
		gap: 0.6rem;
		margin: 0 0 0.4rem;
	}
	.share {
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.track {
		height: 4px;
		overflow: hidden;
		border-radius: 2px;
		background: var(--border);
	}
	/* Scaled, not resized: it then moves on while a stage holds the page up. */
	.bar {
		height: 100%;
		background: #5d9bdc;
		transform-origin: left;
		transition: transform 400ms ease-out;
	}
	@keyframes appear {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.bar {
			transition: none;
		}
	}
</style>
