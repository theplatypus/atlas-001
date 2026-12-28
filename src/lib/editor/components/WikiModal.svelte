<script lang="ts">
	import { tick } from 'svelte';
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';
	import type { Catalogue } from '$i18n/en.js';
	import { TOPICS } from '../paramLayout.js';
	import type { TopicId } from '../paramLayout.js';
	import type { RenderedPage } from '../../wiki/wiki.js';

	/**
	 * The parameter wiki, over the editor: the topics and the open page's
	 * sections on the left, the page on the right. The wiki's code, `marked`
	 * and its pages are fetched the first time it opens, not before.
	 */
	const text = $derived(language.text);
	const said = $derived(text.wiki);
	let dialog: HTMLDialogElement;
	let pageEl = $state<HTMLElement>();
	let page = $state<RenderedPage | null>(null);
	let loading = $state(false);
	let failed = $state<string | null>(null);
	/** What had focus when the wiki opened, to give it back on close. */
	let opener: HTMLElement | null = null;
	let wikiModule: Promise<typeof import('../../wiki/wiki.js')> | null = null;
	let request = 0;

	// Open and close the dialog with the store.
	$effect(() => {
		const open = editor.wiki !== null;
		if (open && !dialog.open) {
			opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
			dialog.showModal();
		} else if (!open && dialog.open) {
			dialog.close();
		}
	});

	// Load the asked-for page, then bring the asked-for section into view. A
	// change of language loads the page again.
	$effect(() => {
		const wiki = editor.wiki;
		if (!wiki) return;
		void show(wiki.topic, wiki.section, text);
	});

	async function show(topic: TopicId, section: string | null, text: Catalogue): Promise<void> {
		const mine = ++request;
		if (page?.topic !== topic || page.language !== text.id) {
			loading = true;
			failed = null;
			try {
				wikiModule ??= import('../../wiki/wiki.js');
				const rendered = await (await wikiModule).loadPage(topic, text);
				if (mine !== request) return;
				page = rendered;
			} catch (error) {
				if (mine !== request) return;
				failed = String(error);
				return;
			} finally {
				if (mine === request) loading = false;
			}
		}
		await tick();
		if (mine !== request) return;
		scrollTo(section ? `wiki-${section.replace('.', '-')}` : null);
	}

	function scrollTo(id: string | null): void {
		if (!pageEl) return;
		if (!id) {
			pageEl.scrollTop = 0;
			return;
		}
		const target = pageEl.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
		if (!target) return;
		target.scrollIntoView({ block: 'start' });
		target.classList.remove('target');
		void target.offsetWidth; // restart the highlight
		target.classList.add('target');
	}

	function onClose(): void {
		if (editor.wiki) editor.closeWiki();
		opener?.focus();
		opener = null;
	}

	/** Links inside a page: other sections and pages stay in the wiki. */
	function onPageClick(event: MouseEvent): void {
		const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-wiki-topic]');
		if (!link) return;
		event.preventDefault();
		const topic = link.dataset.wikiTopic as TopicId;
		const section = link.dataset.wikiSection ?? null;
		if (editor.wiki?.topic === topic && editor.wiki.section === section) {
			scrollTo(section ? `wiki-${section.replace('.', '-')}` : null);
		} else {
			editor.openWiki(topic, section);
		}
	}

	const current = $derived(editor.wiki?.topic ?? null);
</script>

<dialog
	bind:this={dialog}
	class="wiki"
	aria-label={said.title}
	data-testid="wiki"
	onclose={onClose}
	onkeydown={(e) => {
		// Escape closes the wiki (the dialog's own cancel) and nothing else:
		// the map must not also drop its selection.
		if (e.key === 'Escape') e.stopPropagation();
	}}
	onclick={(e) => {
		if (e.target === dialog) dialog.close();
	}}
>
	<div class="frame">
		<nav aria-label={said.contents}>
			<select
				class="narrow-nav"
				aria-label={said.topic}
				value={current ?? ''}
				onchange={(e) => editor.openWiki(e.currentTarget.value as TopicId)}
			>
				{#each TOPICS as topic (topic.id)}
					<option value={topic.id}>{text.topics[topic.id]}</option>
				{/each}
			</select>
			<ul class="topics">
				{#each TOPICS as topic (topic.id)}
					<li>
						<button
							class="nav-topic"
							class:current={current === topic.id}
							aria-current={current === topic.id ? 'page' : undefined}
							data-testid={`wiki-nav-${topic.id}`}
							onclick={() => editor.openWiki(topic.id)}>{text.topics[topic.id]}</button
						>
						{#if current === topic.id && page?.topic === topic.id}
							<ul class="sections">
								{#each page.headings as heading (heading.id)}
									<li class:part={heading.depth === 2}>
										<button onclick={() => scrollTo(heading.id)}>{heading.text}</button>
									</li>
								{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
		</nav>

		<div class="main">
			<button
				class="close"
				aria-label={said.close}
				data-testid="wiki-close"
				onclick={() => dialog.close()}>✕</button
			>
			<article bind:this={pageEl}>
				{#if failed}
					<p class="status">{said.failed(failed)}</p>
				{:else if loading && page?.topic !== current}
					<p class="status" data-testid="wiki-loading">{said.loading}</p>
				{:else if page}
					{#if !page.translated}
						<p class="status note" data-testid="wiki-untranslated">{said.untranslated}</p>
					{/if}
					<!-- Links are anchors, so the keyboard already reaches them; this only routes their clicks. -->
					<div
						class="prose"
						role="presentation"
						lang={page.translated ? undefined : 'en'}
						data-testid={`wiki-page-${page.topic}`}
						onclick={onPageClick}
					>
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- first-party pages only, see wiki.ts -->
						{@html page.html}
					</div>
				{/if}
			</article>
		</div>
	</div>
</dialog>

<style>
	.wiki {
		width: min(80rem, calc(100vw - 2rem));
		height: min(85vh, 60rem);
		max-width: none;
		max-height: none;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
	}
	.wiki::backdrop {
		background: rgba(4, 8, 16, 0.6);
	}
	.frame {
		display: grid;
		grid-template-columns: 14rem minmax(0, 1fr);
		height: 100%;
	}
	nav {
		overflow-y: auto;
		padding: 0.8rem 0.5rem;
		border-right: 1px solid var(--border);
		background: rgba(0, 0, 0, 0.15);
	}
	.narrow-nav {
		display: none;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	nav button {
		display: block;
		width: 100%;
		text-align: left;
		background: transparent;
		border: none;
		border-radius: 3px;
		color: var(--muted);
	}
	nav button:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.05);
		color: var(--text);
	}
	.nav-topic {
		padding: 0.3rem 0.5rem;
		font-size: 0.8rem;
	}
	.nav-topic.current {
		color: var(--text);
		background: #1b2740;
		font-weight: 600;
	}
	.sections {
		margin: 0.15rem 0 0.4rem 0.6rem;
		border-left: 1px solid var(--border);
	}
	.sections button {
		padding: 0.12rem 0.5rem 0.12rem 1.1rem;
		font-size: 0.72rem;
	}
	.sections .part button {
		padding-left: 0.5rem;
		color: var(--text);
		margin-top: 0.25rem;
	}
	.main {
		position: relative;
		min-height: 0;
	}
	.close {
		position: absolute;
		top: 0.6rem;
		right: 0.8rem;
		z-index: 1;
		width: 1.8rem;
		height: 1.8rem;
		padding: 0;
		border-radius: 50%;
	}
	article {
		height: 100%;
		overflow-y: auto;
		padding: 1.2rem 2rem 3rem;
		box-sizing: border-box;
	}
	.status {
		color: var(--muted);
		font-size: 0.85rem;
	}
	.prose {
		max-width: 42rem;
		font-size: 0.85rem;
		line-height: 1.55;
	}
	.prose :global(h1) {
		font-size: 1.5rem;
		margin: 0 0 0.8rem;
	}
	.prose :global(h2) {
		font-size: 1.1rem;
		margin: 2rem 0 0.6rem;
		padding-bottom: 0.25rem;
		border-bottom: 1px solid var(--border);
	}
	.prose :global(h3) {
		font-size: 0.95rem;
		margin: 1.4rem 0 0.3rem;
		scroll-margin-top: 0.8rem;
	}
	.prose :global(h4) {
		font-size: 0.85rem;
		margin: 1rem 0 0.3rem;
		color: var(--muted);
	}
	.prose :global(h3.param) {
		color: #cfe0ff;
		border-radius: 3px;
	}
	.prose :global(h3.target) {
		animation: wiki-target 1.6s ease-out;
	}
	@keyframes wiki-target {
		from {
			background: rgba(110, 168, 254, 0.35);
		}
		to {
			background: transparent;
		}
	}
	.prose :global(.facts) {
		margin: 0 0 0.5rem;
		font-size: 0.72rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.prose :global(p),
	.prose :global(ul),
	.prose :global(ol) {
		margin: 0 0 0.7rem;
	}
	.prose :global(ul),
	.prose :global(ol) {
		padding-left: 1.3rem;
	}
	.prose :global(li) {
		margin: 0.15rem 0;
	}
	.prose :global(a) {
		color: #6ea8fe;
	}
	.prose :global(a.outside)::after {
		content: ' ↗';
		font-size: 0.7em;
	}
	.prose :global(code) {
		font-size: 0.8em;
		background: rgba(255, 255, 255, 0.06);
		padding: 0.05rem 0.25rem;
		border-radius: 3px;
	}
	.prose :global(blockquote) {
		margin: 0 0 0.7rem;
		padding: 0.3rem 0.8rem;
		border-left: 3px solid #2c3e63;
		color: var(--muted);
	}
	.prose :global(table) {
		border-collapse: collapse;
		margin: 0 0 0.8rem;
		font-size: 0.78rem;
	}
	.prose :global(th),
	.prose :global(td) {
		border: 1px solid var(--border);
		padding: 0.25rem 0.5rem;
		text-align: left;
	}
	.prose :global(.figure) {
		display: block;
		margin: 0.8rem 0 1rem;
		text-align: center;
	}
	.prose :global(.figure img) {
		max-width: 100%;
		height: auto;
	}
	.prose :global(.caption) {
		display: block;
		margin-top: 0.3rem;
		font-size: 0.72rem;
		color: var(--muted);
	}
	.prose :global(.broken),
	.prose :global(h3.unknown) {
		color: #ef6d6d;
	}
	@media (max-width: 50rem) {
		.frame {
			grid-template-columns: 1fr;
			grid-template-rows: auto minmax(0, 1fr);
		}
		nav {
			border-right: none;
			border-bottom: 1px solid var(--border);
			padding: 0.5rem 3rem 0.5rem 0.6rem;
		}
		.narrow-nav {
			display: block;
			width: 100%;
			background: var(--surface-2);
			border: 1px solid var(--border);
			color: var(--text);
			border-radius: 3px;
			padding: 0.3rem;
		}
		.topics {
			display: none;
		}
		article {
			padding: 1rem 1.1rem 2rem;
		}
	}
</style>
