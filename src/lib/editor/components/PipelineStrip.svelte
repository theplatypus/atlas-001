<script lang="ts">
	import { editor, STEPS } from '../stores/editorStore.svelte.js';
	import { topicsOfStep } from '../paramLayout.js';
	import { writeCounts } from '../stageCounts.js';
	import { language } from '$i18n/language.svelte.js';
	import type { ArtifactState } from '$world/model/types.js';

	/**
	 * The pipeline at a glance: every stage by name, with its state. Opening
	 * one shows what the stage does and produced, regenerates it, and points at
	 * the topics holding its parameters - the parameters themselves live in the
	 * parameter panel.
	 */
	const text = $derived(language.text);
	const said = $derived(text.pipeline);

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

<section class="strip">
	<header>
		<h2>{said.title}</h2>
		<button onclick={() => editor.runAll()} disabled={editor.busy} data-testid="run-all">
			{said.runStale}
		</button>
	</header>

	<ol class="stages" aria-label={said.stages}>
		{#each STEPS as step, index (step.id)}
			{@const state = stepState(step.id)}
			{@const stage = text.world.stages[step.id]!}
			{@const open = editor.selectedStage === step.id}
			<li>
				<button
					class="stage {state}"
					class:selected={open}
					aria-expanded={open}
					title={said.stageState(stage.label, text.states[state])}
					data-testid={`stage-${step.id}`}
					data-state={state}
					onclick={() => editor.selectStage(open ? null : step.id)}
				>
					<span class="glyph" aria-hidden="true">{STATE_GLYPH[state]}</span>
					<span class="index">{index + 1}</span>
					<span class="name">{stage.label}</span>
					{#if state !== 'valid'}<span class="state">{text.states[state]}</span>{/if}
					<span class="chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
				</button>
				{#if open}
					{@const provenance = editor.provenanceOf(step.id)}
					{@const topics = topicsOfStep(step.id)}
					<div class="details" data-testid={`stage-details-${step.id}`}>
						<p class="description">{stage.description}</p>
						<dl>
							<dt>{said.inputs}</dt>
							<dd>{step.inputs.length ? step.inputs.join(', ') : '—'}</dd>
							<dt>{said.outputs}</dt>
							<dd>{step.outputs.join(', ')}</dd>
							<dt>{said.seedNamespace}</dt>
							<dd class="mono">{editor.seed}::{step.id}</dd>
							{#if provenance}
								<dt>{said.duration}</dt>
								<dd>{text.numbers.write('duration', provenance.durationMs)}</dd>
								<dt>{said.entities}</dt>
								<dd>{writeCounts(text, provenance.counts) || '—'}</dd>
								<dt>{said.paramsHash}</dt>
								<dd class="mono">{provenance.parametersHash.slice(0, 12)}</dd>
								<dt>{said.generated}</dt>
								<dd>{text.numbers.time(new Date(provenance.generatedAt))}</dd>
								{#if provenance.notes?.length}
									<dt>{said.ran}</dt>
									<dd data-testid={`notes-${step.id}`}>{provenance.notes.join('; ')}</dd>
								{/if}
							{/if}
							{#if topics.length}
								<dt>{said.parameters}</dt>
								<dd class="links">
									{#each topics as topic (topic.id)}
										<button
											class="link"
											data-testid={`stage-topic-${topic.id}`}
											onclick={() => {
												editor.paramQuery = '';
												editor.showTopic(topic.id);
											}}>{text.topics[topic.id]}</button
										>
									{/each}
								</dd>
							{/if}
						</dl>
						<div class="actions">
							<button
								onclick={() => editor.run(step.id)}
								disabled={editor.busy}
								data-testid={`run-${step.id}`}>{said.regenerate}</button
							>
							<button onclick={() => editor.runDownstream(step.id)} disabled={editor.busy}>
								{said.downstream}
							</button>
						</div>
					</div>
				{/if}
			</li>
		{/each}
	</ol>

	<label class="live" title={said.autoHint}>
		<input type="checkbox" bind:checked={editor.liveUpdate} data-testid="live-update" />
		{said.auto}
	</label>
</section>

<style>
	.strip {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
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
		gap: 1px;
	}
	.stage {
		display: grid;
		grid-template-columns: 1rem 1.2rem 1fr auto auto;
		align-items: center;
		gap: 0.3rem;
		width: 100%;
		padding: 0.2rem 0.4rem;
		text-align: left;
		font-size: 0.75rem;
		background: transparent;
		border: 1px solid transparent;
		border-radius: 3px;
		color: var(--text);
	}
	.stage:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.04);
	}
	.stage.selected {
		background: #1b2740;
		border-color: #2c3e63;
	}
	.glyph {
		text-align: center;
		font-size: 0.72rem;
	}
	.index {
		font-size: 0.64rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.state {
		font-size: 0.64rem;
		color: var(--muted);
	}
	.chevron {
		font-size: 0.6rem;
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
	.stage.missing .glyph,
	.stage.computing .glyph {
		color: var(--muted);
	}
	.details {
		margin: 2px 0 0.3rem 1.3rem;
		padding: 0.5rem 0.55rem 0.6rem;
		background: rgba(255, 255, 255, 0.02);
		border: 1px solid var(--border);
		border-radius: 4px;
		font-size: 0.75rem;
	}
	.description {
		margin: 0 0 0.5rem;
		color: var(--muted);
	}
	dl {
		display: grid;
		/* A long name wraps rather than squeeze its value out. */
		grid-template-columns: fit-content(50%) 1fr;
		gap: 0.15rem 0.6rem;
		margin: 0 0 0.5rem;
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
		font-size: 0.7rem;
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 0.5rem;
	}
	.link {
		background: transparent;
		border: none;
		padding: 0;
		color: #6ea8fe;
		font-size: 0.75rem;
	}
	.link:hover:not(:disabled) {
		background: transparent;
		text-decoration: underline;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.live {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.75rem;
		color: var(--muted);
	}
</style>
