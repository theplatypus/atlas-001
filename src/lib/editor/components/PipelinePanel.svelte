<script lang="ts">
	import { editor, STEPS } from '../stores/editorStore.svelte.js';
	import type { ArtifactState } from '$world/model/types.js';

	let openStep = $state<string | null>(STEPS[0]?.id ?? null);

	const STATE_GLYPH: Record<ArtifactState, string> = {
		valid: '✓',
		dirty: '○',
		missing: '·',
		computing: '…',
		error: '!',
		overridden: '✎'
	};

	function stepState(stepId: string): ArtifactState {
		const step = STEPS.find((s) => s.id === stepId)!;
		const states = step.outputs.map((o) => editor.stateOf(o));
		if (states.includes('error')) return 'error';
		if (states.includes('computing')) return 'computing';
		if (states.includes('missing')) return 'missing';
		if (states.includes('dirty')) return 'dirty';
		return 'valid';
	}
</script>

<section class="panel">
	<header>
		<h2>Pipeline</h2>
		<button onclick={() => editor.runAll()} disabled={editor.busy} data-testid="run-all">
			Run stale
		</button>
	</header>

	<ul class="stages">
		{#each STEPS as step (step.id)}
			{@const state = stepState(step.id)}
			<li>
				<button
					class="stage {state}"
					aria-expanded={openStep === step.id}
					data-testid={`stage-${step.id}`}
					data-state={state}
					onclick={() => {
						openStep = openStep === step.id ? null : step.id;
						// Opening a stage shows what it is about; closing it goes back
						// to the view from before.
						if (openStep) editor.focusStep(step.id);
						else editor.leaveStep();
					}}
				>
					<span class="glyph">{STATE_GLYPH[state]}</span>
					<span class="label">{step.label}</span>
					<span class="state">{state}</span>
				</button>

				{#if openStep === step.id}
					{@const provenance = editor.provenanceOf(step.id)}
					{@const params = editor.paramsOf(step.id)}
					<div class="details">
						<p class="description">{step.description}</p>

						<dl>
							<dt>Inputs</dt>
							<dd>{step.inputs.length ? step.inputs.join(', ') : '—'}</dd>
							<dt>Outputs</dt>
							<dd>{step.outputs.join(', ')}</dd>
							<dt>Seed namespace</dt>
							<dd class="mono">{editor.seed}::{step.id}</dd>
							{#if provenance}
								<dt>Duration</dt>
								<dd>{provenance.durationMs.toFixed(1)} ms</dd>
								<dt>Entities</dt>
								<dd>
									{Object.entries(provenance.counts)
										.map(([k, v]) => `${v} ${k}`)
										.join(', ') || '—'}
								</dd>
								<dt>Params hash</dt>
								<dd class="mono">{provenance.parametersHash.slice(0, 12)}</dd>
								<dt>Generated</dt>
								<dd>{new Date(provenance.generatedAt).toLocaleTimeString()}</dd>
								{#if provenance.notes?.length}
									<dt>Ran</dt>
									<dd data-testid={`notes-${step.id}`}>{provenance.notes.join('; ')}</dd>
								{/if}
							{/if}
						</dl>

						<div class="params">
							{#each step.paramSpecs as spec (spec.key)}
								<label>
									<span>{spec.label}</span>
									{#if spec.kind === 'number'}
										<input
											type="number"
											min={spec.min}
											max={spec.max}
											step={spec.step}
											value={params[spec.key] as number}
											data-testid={`param-${step.id}-${spec.key}`}
											onchange={(e) =>
												editor.setParam(step.id, spec.key, Number(e.currentTarget.value))}
										/>
									{:else if spec.kind === 'boolean'}
										<input
											type="checkbox"
											checked={params[spec.key] === true}
											data-testid={`param-${step.id}-${spec.key}`}
											onchange={(e) => editor.setParam(step.id, spec.key, e.currentTarget.checked)}
										/>
									{:else if spec.kind === 'choice'}
										<select
											value={String(params[spec.key])}
											data-testid={`param-${step.id}-${spec.key}`}
											onchange={(e) => editor.setParam(step.id, spec.key, e.currentTarget.value)}
										>
											{#each spec.options as option (option.value)}
												<option value={option.value}>{option.label}</option>
											{/each}
										</select>
									{:else}
										<input
											type="text"
											value={String(params[spec.key] ?? '')}
											onchange={(e) => editor.setParam(step.id, spec.key, e.currentTarget.value)}
										/>
									{/if}
								</label>
								{#if spec.help}<p class="help">{spec.help}</p>{/if}
							{/each}
						</div>

						<div class="actions">
							<button
								onclick={() => editor.run(step.id)}
								disabled={editor.busy}
								data-testid={`run-${step.id}`}>Regenerate stage</button
							>
							<button onclick={() => editor.runDownstream(step.id)} disabled={editor.busy}>
								+ downstream
							</button>
							<button onclick={() => editor.resetParams(step.id)} disabled={editor.busy}>
								Reset params
							</button>
						</div>
					</div>
				{/if}
			</li>
		{/each}
	</ul>

	<label class="live">
		<input type="checkbox" bind:checked={editor.liveUpdate} data-testid="live-update" />
		Auto-regenerate after edits
	</label>
	<p class="live-help">
		When off, an edit only marks the downstream stages dirty; the map keeps showing the previous
		result until you regenerate.
	</p>
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	h2 {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		margin: 0;
		color: var(--muted);
	}
	.stages {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.stage {
		width: 100%;
		display: grid;
		grid-template-columns: 1.2rem 1fr auto;
		gap: 0.5rem;
		align-items: center;
		text-align: left;
		background: var(--surface);
		border: 1px solid transparent;
		color: var(--text);
		padding: 0.45rem 0.55rem;
		border-radius: 4px;
		cursor: pointer;
	}
	.stage:hover {
		border-color: var(--border);
	}
	.stage .state {
		font-size: 0.7rem;
		color: var(--muted);
	}
	.stage.valid .glyph {
		color: #6fcf97;
	}
	.stage.dirty .glyph,
	.stage.dirty .state {
		color: #f0c674;
	}
	.stage.error .glyph,
	.stage.error .state {
		color: #ef6d6d;
	}
	.details {
		padding: 0.5rem 0.55rem 0.7rem;
		background: rgba(255, 255, 255, 0.02);
		border-radius: 0 0 4px 4px;
		font-size: 0.78rem;
	}
	.description {
		margin: 0 0 0.5rem;
		color: var(--muted);
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.15rem 0.6rem;
		margin: 0 0 0.6rem;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.mono {
		font-family: ui-monospace, monospace;
		font-size: 0.72rem;
	}
	.params label {
		display: grid;
		grid-template-columns: 1fr 5.5rem;
		align-items: center;
		gap: 0.4rem;
		margin-bottom: 0.3rem;
	}
	.help {
		margin: -0.15rem 0 0.4rem;
		color: var(--muted);
		font-size: 0.7rem;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin-top: 0.5rem;
	}
	.live {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.live-help {
		margin: 0;
		font-size: 0.7rem;
		color: var(--muted);
		opacity: 0.8;
	}
</style>
