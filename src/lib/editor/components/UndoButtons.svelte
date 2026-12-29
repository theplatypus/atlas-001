<script lang="ts">
	import { editor } from '../stores/editorStore.svelte.js';
	import { language } from '$i18n/language.svelte.js';

	/** Undo and redo, on the map and from the keyboard. */
	const said = $derived(language.text.map);
	const undo = $derived(said.undo(editor.undoable));
	const redo = $derived(said.redo(editor.redoable));

	/** The inputs nothing is typed in, which leave the shortcuts to the map. */
	const NOT_TEXT = ['checkbox', 'radio', 'range', 'button', 'file'];

	/** Whether the browser has text of its own to undo there. */
	function holdsText(target: EventTarget | null): boolean {
		if (target instanceof HTMLInputElement) return !NOT_TEXT.includes(target.type);
		return (
			target instanceof HTMLElement &&
			(target instanceof HTMLTextAreaElement || target.isContentEditable)
		);
	}

	function onkeydown(event: KeyboardEvent): void {
		// Command on a Mac, Control elsewhere; both at once is another shortcut.
		if (event.ctrlKey === event.metaKey || event.altKey) return;
		const key = event.key.toLowerCase();
		const again = (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey);
		if (key !== 'z' && !again) return;
		if (holdsText(event.target)) return;
		if (document.querySelector('dialog[open], [role="dialog"]')) return;
		event.preventDefault();
		// Held down, it would run through every edit before the first is seen undone.
		if (event.repeat) return;
		void (again ? editor.redo() : editor.undo());
	}
</script>

<svelte:window {onkeydown} />

<div class="undo">
	<button
		data-testid="undo"
		aria-label={undo}
		aria-keyshortcuts="Control+Z Meta+Z"
		title={undo}
		disabled={editor.undoable === null}
		onclick={() => editor.undo()}
	>
		<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
			<path
				d="M6 2.5 2.5 6 6 9.5M2.5 6h7a4 4 0 0 1 0 8H6"
				fill="none"
				stroke="currentColor"
				stroke-width="1.7"
			/>
		</svg>
	</button>
	<button
		data-testid="redo"
		aria-label={redo}
		aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
		title={redo}
		disabled={editor.redoable === null}
		onclick={() => editor.redo()}
	>
		<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
			<path
				d="M10 2.5 13.5 6 10 9.5M13.5 6h-7a4 4 0 0 0 0 8H10"
				fill="none"
				stroke="currentColor"
				stroke-width="1.7"
			/>
		</svg>
	</button>
</div>

<style>
	.undo {
		position: absolute;
		top: 0.75rem;
		left: 2rem;
		z-index: 3;
		display: flex;
		gap: 0.35rem;
	}
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 2.1rem;
		height: 1.85rem;
		padding: 0;
		background: rgba(10, 15, 26, 0.9);
		box-shadow: 0 2px 10px rgb(0 0 0 / 0.35);
	}
</style>
