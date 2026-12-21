<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import {
		clampToSpec,
		formatParamValue,
		positionOf,
		sameParamValue,
		sliderRange,
		valueAt
	} from '../paramValues.js';
	import type { StepId } from '$world/model/ids.js';

	/**
	 * One stage parameter: its label and unit, whether it differs from its
	 * default, a reset, its summary, and its long help on request. A number is
	 * a slider beside a field; the slider shows its value while it moves and
	 * changes the parameter only on release, so a drag regenerates once.
	 */
	let { step, paramKey }: { step: StepId; paramKey: string } = $props();

	const spec = $derived(editor.specOf(step, paramKey)!);
	const value = $derived(editor.paramsOf(step)[paramKey]);
	const fallback = $derived(editor.defaultOf(step, paramKey));
	const changed = $derived(editor.isChanged(step, paramKey));
	const helpId = $derived(`${step}.${paramKey}`);
	const helpOpen = $derived(editor.openHelp === helpId);
	const testId = $derived(`param-${step}-${paramKey}`);

	/** The slider position while it is held; null when it shows the parameter. */
	let held = $state<number | null>(null);

	function commit(next: unknown): void {
		if (sameParamValue(spec, next, value)) return;
		editor.setParam(step, paramKey, next);
	}

	/** Where the default sits along the track, as a fraction. */
	const defaultFraction = $derived.by(() => {
		if (spec.kind !== 'number') return 0;
		const range = sliderRange(spec);
		const position = positionOf(spec, fallback as number);
		return (position - range.min) / (range.max - range.min);
	});

	const shown = $derived(
		spec.kind === 'number' && held !== null ? valueAt(spec, held) : (value as number)
	);
</script>

<div class="param" class:changed data-param={helpId}>
	<div class="head">
		<label for={testId}>{spec.label}</label>
		{#if spec.help}
			<button
				class="icon"
				class:active={helpOpen}
				aria-label={`About ${spec.label}`}
				aria-expanded={helpOpen}
				data-testid={`help-${step}-${paramKey}`}
				onclick={() => (editor.openHelp = helpOpen ? null : helpId)}>i</button
			>
		{/if}
		<span class="spacer"></span>
		{#if changed}
			<span class="dot" title="Changed from its default" aria-label="Changed"></span>
			<button
				class="icon"
				aria-label={`Reset ${spec.label} to its default`}
				title="Reset to the default"
				data-testid={`reset-${step}-${paramKey}`}
				onclick={() => editor.resetParam(step, paramKey)}>↺</button
			>
		{/if}
		{#if spec.kind === 'boolean'}
			<input
				id={testId}
				type="checkbox"
				checked={value === true}
				data-testid={testId}
				onchange={(e) => commit(e.currentTarget.checked)}
			/>
		{/if}
	</div>

	{#if spec.kind === 'number'}
		{@const range = sliderRange(spec)}
		<div class="number">
			<div class="track">
				<input
					type="range"
					min={range.min}
					max={range.max}
					step={range.step}
					value={held ?? positionOf(spec, value as number)}
					aria-label={spec.label}
					data-testid={`${testId}-slider`}
					oninput={(e) => (held = Number(e.currentTarget.value))}
					onchange={(e) => {
						const next = valueAt(spec, Number(e.currentTarget.value));
						held = null;
						commit(next);
					}}
				/>
				<span
					class="default"
					style:left={`calc(${defaultFraction * 100}% + ${(0.5 - defaultFraction) * 12}px)`}
					title="Default"
				></span>
			</div>
			<span class="field">
				<input
					id={testId}
					type="number"
					min={spec.min}
					max={spec.max}
					step={spec.step}
					value={formatParamValue(spec, shown)}
					data-testid={testId}
					onchange={(e) => {
						const next = clampToSpec(spec, Number(e.currentTarget.value));
						e.currentTarget.value = formatParamValue(spec, next);
						commit(next);
					}}
				/>
				<span class="unit">{spec.unit ?? ''}</span>
			</span>
		</div>
	{:else if spec.kind === 'choice'}
		<select
			id={testId}
			value={String(value)}
			data-testid={testId}
			onchange={(e) => commit(e.currentTarget.value)}
		>
			{#each spec.options as option (option.value)}
				<option value={option.value}>{option.label}</option>
			{/each}
		</select>
	{:else if spec.kind === 'string'}
		<input
			id={testId}
			type="text"
			value={String(value ?? '')}
			data-testid={testId}
			onchange={(e) => commit(e.currentTarget.value)}
		/>
	{/if}

	<p class="summary">{spec.summary}</p>
	{#if helpOpen && spec.help}
		<p class="help" data-testid={`help-text-${step}-${paramKey}`}>{spec.help}</p>
	{/if}
</div>

<style>
	.param {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.35rem 0;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		min-height: 1.3rem;
	}
	.head label {
		font-size: 0.78rem;
	}
	.spacer {
		flex: 1;
	}
	.icon {
		width: 1.15rem;
		height: 1.15rem;
		padding: 0;
		border-radius: 50%;
		font-size: 0.65rem;
		line-height: 1;
		color: var(--muted);
		background: transparent;
	}
	.icon.active {
		color: var(--text);
		border-color: var(--muted);
	}
	.dot {
		width: 0.4rem;
		height: 0.4rem;
		border-radius: 50%;
		background: #f0c674;
	}
	.number {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0.5rem;
		align-items: center;
	}
	.track {
		position: relative;
		display: flex;
		align-items: center;
	}
	input[type='range'] {
		width: 100%;
		margin: 0;
		accent-color: #6ea8fe;
	}
	.default {
		position: absolute;
		bottom: -0.35rem;
		width: 1px;
		height: 0.35rem;
		background: var(--muted);
		pointer-events: none;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.field input {
		width: 4.4rem;
	}
	/* A fixed column, so every slider on the panel has the same length. */
	.unit {
		width: 2.6rem;
		font-size: 0.66rem;
		color: var(--muted);
		white-space: nowrap;
	}
	select {
		width: 100%;
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.25rem 0.35rem;
		font-size: 0.78rem;
	}
	.summary {
		margin: 0.1rem 0 0;
		font-size: 0.68rem;
		color: var(--muted);
		line-height: 1.3;
	}
	.help {
		margin: 0.2rem 0 0;
		padding: 0.4rem 0.5rem;
		font-size: 0.7rem;
		line-height: 1.4;
		background: var(--surface);
		border-left: 2px solid var(--border);
		border-radius: 0 3px 3px 0;
	}
	.changed .head label {
		color: #f0c674;
	}
</style>
