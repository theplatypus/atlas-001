<script lang="ts">
	/**
	 * Development page: the mountain-lab experiment, from its exact port.
	 *
	 * The reference the relief skeleton is calibrated against. Same controls
	 * as the experiment: seed, side valleys, variation, guides, and dragging an
	 * anchor (confluences carry their tributaries) with regeneration on release.
	 */
	import { onMount } from 'svelte';
	import {
		LAB_JOINS,
		LAB_N,
		LAB_RIDGE_START,
		generateLab,
		labActive,
		labDefaultCurves,
		labLine,
		shadeLab,
		connectLab,
		type LabPoint
	} from '$world/skeleton/lab/mountainLab.js';

	const SIZE = 720;
	let canvas: HTMLCanvasElement;
	const base = typeof document === 'undefined' ? undefined : document.createElement('canvas');

	let seed = $state(4317);
	let branches = $state(5);
	let variation = $state(75);
	let guides = $state(false);
	let status = $state('');
	let curves: LabPoint[][] = labDefaultCurves();
	let drag: [number, number] | null = null;
	let pending: ReturnType<typeof setTimeout> | undefined;

	function rebuild() {
		clearTimeout(pending);
		status = 'Eroding terrain…';
		pending = setTimeout(() => {
			const started = performance.now();
			const h = generateLab(seed >>> 0, curves, branches, variation / 100);
			const image = new ImageData(new Uint8ClampedArray(shadeLab(h)), LAB_N, LAB_N);
			base!.width = base!.height = LAB_N;
			base!.getContext('2d')!.putImageData(image, 0, 0);
			draw();
			status = `${LAB_N} × ${LAB_N} samples in ${(performance.now() - started).toFixed(0)} ms`;
		}, 30);
	}

	function draw() {
		const ctx = canvas.getContext('2d')!;
		ctx.imageSmoothingEnabled = true;
		ctx.drawImage(base!, 0, 0, SIZE, SIZE);
		if (!guides) return;
		curves.forEach((anchors, k) => {
			if (!labActive(k, branches)) return;
			ctx.strokeStyle = k >= LAB_RIDGE_START ? '#af5021' : '#0077ab';
			ctx.lineWidth = k === 0 ? 3 : 2;
			ctx.beginPath();
			labLine(anchors, k, seed >>> 0, variation / 100).forEach(([x, y], i) =>
				i ? ctx.lineTo(x * SIZE, y * SIZE) : ctx.moveTo(x * SIZE, y * SIZE)
			);
			ctx.stroke();
			anchors.forEach(([x, y], j) => {
				if (LAB_JOINS[k] && j === 0) return;
				const junction = LAB_JOINS.slice(1, 1 + branches).some(
					(join) => join![0] === k && join![1] === j
				);
				ctx.beginPath();
				ctx.arc(x * SIZE, y * SIZE, junction ? 9 : 5, 0, 2 * Math.PI);
				ctx.fillStyle = '#fffdf6';
				ctx.fill();
				ctx.stroke();
			});
		});
	}

	function position(e: PointerEvent): LabPoint {
		const r = canvas.getBoundingClientRect();
		const clamp = (v: number) => Math.max(0, Math.min(1, v / r.width));
		return [clamp(e.clientX - r.left), clamp(e.clientY - r.top)];
	}

	function down(e: PointerEvent) {
		if (!guides) return;
		const [x, y] = position(e);
		let best = 16 / canvas.clientWidth;
		curves.forEach((anchors, k) =>
			anchors.forEach(([px, py], j) => {
				if (!labActive(k, branches) || (LAB_JOINS[k] && j === 0)) return;
				const d = Math.hypot(px - x, py - y);
				if (d < best) {
					best = d;
					drag = [k, j];
				}
			})
		);
		if (drag) canvas.setPointerCapture(e.pointerId);
	}

	function move(e: PointerEvent) {
		if (!drag) return;
		const [k, j] = drag;
		const p = position(e);
		if (k === 0) {
			const trunk = curves[0]!;
			p[0] =
				j === 0
					? 0
					: j === trunk.length - 1
						? 1
						: Math.max(trunk[j - 1]![0] + 0.015, Math.min(trunk[j + 1]![0] - 0.015, p[0]));
		}
		curves[k]![j] = p;
		connectLab(curves);
		draw();
	}

	function up() {
		if (!drag) return;
		drag = null;
		rebuild();
	}

	function reset() {
		curves = labDefaultCurves();
		rebuild();
	}

	onMount(rebuild);
</script>

<svelte:head>
	<title>Mountain lab</title>
</svelte:head>

<main>
	<h1>Mountain lab</h1>
	<p class="lede">
		Exact port of the mountain-lab experiment, the reference for the world's relief skeleton.
	</p>
	<div class="layout">
		<canvas
			bind:this={canvas}
			width={SIZE}
			height={SIZE}
			data-testid="lab-canvas"
			aria-label="Shaded relief with draggable valley and ridge anchors"
			onpointerdown={down}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={up}
		></canvas>
		<aside>
			<label
				>Random seed
				<input
					type="number"
					min="0"
					max="4294967295"
					step="1"
					bind:value={seed}
					onchange={rebuild}
				/>
			</label>
			<button
				onclick={() => {
					seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
					rebuild();
				}}>Try another seed</button
			>
			<label
				>Major side valleys <output>{branches}</output>
				<input type="range" min="0" max="5" bind:value={branches} oninput={rebuild} />
			</label>
			<label
				>Landform variation <output>{variation}%</output>
				<input type="range" min="0" max="100" step="5" bind:value={variation} oninput={rebuild} />
			</label>
			<label
				><input type="checkbox" bind:checked={guides} onchange={draw} /> Show control points</label
			>
			<p>
				<i class="key valley"></i>Valleys and confluences<br /><i class="key ridge"></i>Mountain
				ridges
			</p>
			<small
				>Drag a point to reshape a curve. Larger points are confluences: moving one carries its
				tributaries with it. Release to regenerate.</small
			>
			<button onclick={reset}>Reset curves</button>
			<small role="status" data-testid="lab-status">{status}</small>
		</aside>
	</div>
</main>

<style>
	main {
		max-width: 1080px;
		margin: auto;
		padding: 24px;
		height: 100%;
		overflow: auto;
		box-sizing: border-box;
	}
	h1 {
		margin: 0 0 4px;
		font-weight: 600;
	}
	.lede {
		margin: 0 0 16px;
		color: var(--muted);
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 230px;
		gap: 24px;
	}
	canvas {
		width: 100%;
		aspect-ratio: 1;
		display: block;
		touch-action: none;
		background: #dddace;
	}
	aside {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-weight: 600;
	}
	label:has(input[type='checkbox']) {
		flex-direction: row;
		align-items: center;
	}
	small {
		color: var(--muted);
	}
	p {
		margin: 0;
	}
	.key {
		display: inline-block;
		width: 25px;
		height: 3px;
		vertical-align: middle;
		margin-right: 8px;
	}
	.valley {
		background: #0077ab;
	}
	.ridge {
		background: #af5021;
	}
	@media (max-width: 680px) {
		.layout {
			grid-template-columns: 1fr;
		}
	}
</style>
