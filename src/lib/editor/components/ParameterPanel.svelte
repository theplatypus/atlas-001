<script lang="ts">
	import { onMount } from 'svelte';
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';
	import { TOPICS, topicById } from '../paramLayout.js';
	import type { ParamGroup, Placement, TopicId } from '../paramLayout.js';
	import { MIN_QUERY, searchParams } from '../paramSearch.js';
	import { GEOMETRY_DETAIL } from '../geometryDetail.js';
	import type { GeometryDetail } from '../geometryDetail.js';
	import ParamControl from './ParamControl.svelte';

	/**
	 * Stage parameters by topic: what a person wants to change, whichever
	 * stage computes it. Each topic is a menu that drops down under its own
	 * header, one open at a time, its main parameters shown and the rest behind
	 * More; a search lists matches from every topic.
	 */
	const text = $derived(language.text);
	const said = $derived(text.params);
	let search: HTMLInputElement;
	let moreOpen = $state<Partial<Record<TopicId, boolean>>>({});

	const searching = $derived(editor.paramQuery.trim().length >= MIN_QUERY);
	const results = $derived(searching ? searchParams(editor.paramQuery, text) : []);

	/** A group's placements that are, or are not, main. */
	function part(group: ParamGroup, main: boolean): Placement[] {
		return group.params.filter((p) => Boolean(p.main) === main);
	}

	function openFromResult(id: TopicId): void {
		editor.paramQuery = '';
		if (editor.openTopic !== id) editor.showTopic(id);
	}

	onMount(() => {
		// "/" jumps to the search, unless the user is typing somewhere already.
		function onKey(event: KeyboardEvent): void {
			if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
			const target = event.target as HTMLElement | null;
			if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
			event.preventDefault();
			search?.focus();
		}
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});
</script>

<section class="panel">
	<h2>{said.title}</h2>

	<input
		bind:this={search}
		bind:value={editor.paramQuery}
		class="search"
		type="search"
		placeholder={said.searchHint}
		aria-label={said.search}
		data-testid="param-search"
		onkeydown={(e) => {
			if (e.key === 'Escape') {
				editor.paramQuery = '';
				e.currentTarget.blur();
			}
		}}
	/>

	{#if searching}
		<div class="results" data-testid="param-results">
			{#each results as placed (`${placed.step}.${placed.key}`)}
				<div class="result">
					<button
						class="chip-link"
						data-testid={`result-topic-${placed.step}-${placed.key}`}
						onclick={() => openFromResult(placed.topic.id)}
					>
						{text.topics[placed.topic.id]}{placed.group.id
							? ` · ${text.groups[placed.group.id]}`
							: ''}
					</button>
					<ParamControl step={placed.step} paramKey={placed.key} />
				</div>
			{:else}
				<p class="empty">{said.noMatch(editor.paramQuery.trim())}</p>
			{/each}
		</div>
	{:else}
		<div class="topics">
			{#each TOPICS as entry (entry.id)}
				{@const count = editor.changedCount(entry.id)}
				{@const open = editor.openTopic === entry.id}
				<div class="menu" class:open>
					<button
						class="topic"
						aria-expanded={open}
						data-testid={`topic-${entry.id}`}
						onclick={() => editor.showTopic(open ? null : entry.id)}
					>
						<span class="label">{text.topics[entry.id]}</span>
						{#if count > 0}<span class="count" title={said.changedCount(count)}
								>{text.numbers.plain(count)}</span
							>{/if}
						<span class="chevron" aria-hidden="true">▾</span>
					</button>
					{#if open}
						{@const topic = topicById(entry.id)}
						{@const rest = topic.groups.reduce((n, g) => n + part(g, false).length, 0)}
						<div
							class="topic-body"
							role="region"
							aria-label={text.topics[topic.id]}
							data-testid={`topic-body-${topic.id}`}
						>
							<div class="toolbar">
								<button
									class="about"
									aria-haspopup="dialog"
									data-testid={`wiki-topic-${topic.id}`}
									onclick={() => editor.openWiki(topic.id)}
								>
									{said.about(text.topics[topic.id])}
								</button>
								<button
									class="small"
									disabled={count === 0}
									data-testid={`reset-topic-${topic.id}`}
									onclick={() => editor.resetTopic(topic.id)}
								>
									{said.resetTopic}
								</button>
							</div>

							{#if topic.id === 'drawing'}
								<label class="detail">
									<span>{said.detail}</span>
									<select
										value={editor.geometryDetail}
										onchange={(e) =>
											editor.setGeometryDetail(e.currentTarget.value as GeometryDetail)}
										data-testid="topic-geometry-detail"
									>
										{#each Object.keys(GEOMETRY_DETAIL) as GeometryDetail[] as level (level)}
											<option value={level}>{text.detail[level]}</option>
										{/each}
										{#if editor.geometryDetail === 'custom'}<option value="custom" disabled
												>{text.detail.custom}</option
											>{/if}
									</select>
								</label>
								<p class="summary">
									{said.detailHelp}
								</p>
							{/if}

							{#each topic.groups as group, index (group.id ?? index)}
								{@const mains = part(group, true)}
								{#if mains.length}
									{#if group.id}<h4>{text.groups[group.id]}</h4>{/if}
									{#each mains as placed (`${placed.step}.${placed.key}`)}
										<ParamControl step={placed.step} paramKey={placed.key} />
									{/each}
								{/if}
							{/each}

							{#if rest > 0}
								<button
									class="more"
									aria-expanded={Boolean(moreOpen[topic.id])}
									data-testid={`more-${topic.id}`}
									onclick={() => (moreOpen[topic.id] = !moreOpen[topic.id])}
								>
									{moreOpen[topic.id] ? '▾' : '▸'}
									{said.more(rest)}
								</button>
								{#if moreOpen[topic.id]}
									<div class="more-body">
										{#each topic.groups as group, index (group.id ?? index)}
											{@const others = part(group, false)}
											{#if others.length}
												{#if group.id}<h4>{text.groups[group.id]}</h4>{/if}
												{#each others as placed (`${placed.step}.${placed.key}`)}
													<ParamControl step={placed.step} paramKey={placed.key} />
												{/each}
											{/if}
										{/each}
									</div>
								{/if}
							{/if}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	h2 {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		margin: 0;
		color: var(--muted);
	}
	.search {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.3rem 0.45rem;
		font-size: 0.78rem;
		width: 100%;
		box-sizing: border-box;
	}
	.topics {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.menu {
		border: 1px solid var(--border);
		border-radius: 4px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.menu.open {
		border-color: #2c3e63;
	}
	.topic {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		width: 100%;
		padding: 0.35rem 0.55rem;
		border: none;
		border-radius: 0;
		background: transparent;
		text-align: left;
		font-size: 0.78rem;
		color: var(--text);
	}
	.topic:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.05);
	}
	.menu.open .topic {
		background: #1b2740;
		font-weight: 600;
	}
	.label {
		flex: 1;
	}
	.chevron {
		font-size: 0.65rem;
		color: var(--muted);
		transform: rotate(-90deg);
		transition: transform 0.12s ease;
	}
	.menu.open .chevron {
		transform: none;
		color: var(--text);
	}
	.count {
		min-width: 1rem;
		padding: 0 0.25rem;
		border-radius: 999px;
		background: #f0c674;
		color: #0a0f1a;
		font-size: 0.62rem;
		font-weight: 600;
		text-align: center;
	}
	.topic-body {
		display: flex;
		flex-direction: column;
		padding: 0.3rem 0.55rem 0.6rem;
		border-top: 1px solid var(--border);
		background: rgba(0, 0, 0, 0.12);
	}
	.toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.about {
		background: transparent;
		border: none;
		padding: 0;
		font-size: 0.7rem;
		color: #6ea8fe;
		text-align: left;
	}
	.about:hover:not(:disabled) {
		background: transparent;
		text-decoration: underline;
	}
	h4 {
		margin: 0.6rem 0 0;
		font-size: 0.68rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.small {
		font-size: 0.68rem;
		padding: 0.2rem 0.45rem;
	}
	.more {
		margin-top: 0.4rem;
		align-self: flex-start;
		background: transparent;
		border: none;
		padding: 0.2rem 0;
		color: var(--muted);
	}
	.more:hover:not(:disabled) {
		background: transparent;
		color: var(--text);
	}
	.more-body {
		display: flex;
		flex-direction: column;
	}
	.detail {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.78rem;
		padding-top: 0.35rem;
	}
	.detail select {
		background: var(--surface-2);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 3px;
		padding: 0.25rem 0.35rem;
		font-size: 0.78rem;
	}
	.summary {
		margin: 0.1rem 0 0.2rem;
		font-size: 0.68rem;
		color: var(--muted);
	}
	.results {
		display: flex;
		flex-direction: column;
	}
	.result {
		border-bottom: 1px solid var(--border);
		padding: 0.3rem 0;
	}
	.chip-link {
		background: transparent;
		border: none;
		padding: 0;
		font-size: 0.64rem;
		color: #6ea8fe;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.chip-link:hover:not(:disabled) {
		background: transparent;
		text-decoration: underline;
	}
	.empty {
		font-size: 0.75rem;
		color: var(--muted);
		margin: 0.2rem 0;
	}
</style>
