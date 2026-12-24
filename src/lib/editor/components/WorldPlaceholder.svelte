<script lang="ts">
	import { fade } from 'svelte/transition';
	import { editor } from '../stores/editorStore.svelte.js';
	import { graticulePath } from '../graticule.js';

	/**
	 * What stands where the map will be until there is a world: a bare globe,
	 * turning slowly, behind the welcome card and then on its own while
	 * the world is made. It fades away once the world is there to be drawn.
	 */
	const waiting = $derived(!editor.hasWorld);

	const RADIUS = 100;
	const DEGREES_PER_SECOND = 4;
	let turn = $state(0);
	const lines = $derived(graticulePath(turn, RADIUS));

	$effect(() => {
		if (!waiting || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let last = performance.now();
		let frame = requestAnimationFrame(function step(now) {
			turn = (turn + ((now - last) / 1000) * DEGREES_PER_SECOND) % 360;
			last = now;
			frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	});
</script>

{#if waiting}
	<div
		class="placeholder"
		class:busy={editor.busy}
		data-testid="world-placeholder"
		aria-hidden="true"
		in:fade={{ duration: 200 }}
		out:fade={{ duration: 900 }}
	>
		<svg viewBox="-130 -130 260 260">
			<defs>
				<radialGradient id="placeholder-ocean" cx="36%" cy="30%" r="75%">
					<stop offset="0%" stop-color="#1d4470" />
					<stop offset="55%" stop-color="#122c4c" />
					<stop offset="100%" stop-color="#0a1528" />
				</radialGradient>
				<radialGradient id="placeholder-glow">
					<stop offset="74%" stop-color="#5d9bdc" stop-opacity="0.26" />
					<stop offset="100%" stop-color="#5d9bdc" stop-opacity="0" />
				</radialGradient>
			</defs>
			<circle class="glow" r="130" fill="url(#placeholder-glow)" />
			<circle r={RADIUS} fill="url(#placeholder-ocean)" />
			<path d={lines} />
			<circle class="rim" r={RADIUS} />
		</svg>
	</div>
{/if}

<style>
	.placeholder {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		overflow: hidden;
		background: radial-gradient(circle at center, #101c30 0%, var(--bg) 70%);
	}
	svg {
		width: 100%;
		height: 100%;
	}
	path,
	.rim {
		fill: none;
		stroke: #9cc4ee;
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
	}
	path {
		stroke-opacity: 0.2;
	}
	.rim {
		stroke-opacity: 0.35;
	}
	/* The halo breathes while a world is being made. */
	.busy .glow {
		animation: breathe 2.4s ease-in-out infinite;
	}
	@keyframes breathe {
		50% {
			opacity: 0.35;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.busy .glow {
			animation: none;
		}
	}
</style>
