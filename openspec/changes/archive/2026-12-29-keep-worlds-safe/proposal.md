# Proposal

## Why

A world exists only in the open tab. Closing or reloading it loses everything not exported by hand, with no warning. The dice sits beside the seed field and replaces the world, edits included, in one click. For an editor whose point is shaping a world over time, that is the first thing a v1 has to fix.

## What Changes

- **The world is saved in the browser as it is worked on**, shortly after each run or edit, with nothing to press.
- **The welcome card offers to continue** the last world when the editor opens, above "Generate a world". Nothing is loaded unasked.
- **Recent worlds.** Replacing a world, by the dice, "Generate new world" or Import, keeps the one before. A list in the World panel and on the welcome card opens any of the last ten, or removes it.
- **No question before replacing a world**, since nothing is lost. The status line says the world before was kept, with a button to go back to it.
- **A warning on closing the tab** only while the latest changes are not saved yet.
- **When the browser cannot store worlds** (private windows, a full disk, storage turned off), the editor says so, and asks before replacing or leaving a world with edits that were not exported.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `editor-session`: new requirements for saving, recent worlds and leaving. "Welcome with a random world" offers to continue, and "Seed field and generation" keeps the world it replaces.

## Impact

- **Code:** a new `src/lib/editor/storage/` over the browser's IndexedDB, `editorStore.svelte.ts` (when to save, replacing worlds), `Welcome.svelte`, `WorldPanel.svelte`, `+page.svelte` (the status line's button). The world model, the pipeline and the file format do not change: what is stored is a `.world` file.
- **Storage:** up to about 90 MB, two whole planets, plus a few kilobytes per older world.
- **Privacy:** worlds stay in the browser. Nothing is sent anywhere.
- **Tests:** a new end-to-end suite. Existing ones start with empty storage; those that reload the page will now find the welcome card offering to continue.
- **Not in this change:** accounts, sync between devices, saving to a file on disk without asking.
- **Coordination:** `name-worlds-and-places` adds names, which the list then shows. Until then it shows seeds.
