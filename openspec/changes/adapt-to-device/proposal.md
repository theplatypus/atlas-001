# Proposal

## Why

Since v0.29.0 a planet fits in the memory of the iPhone it used to crash. It still takes some 1.5 GB in Safari, and a phone that allows a page less has no way out: the page closes, and closes again at the next try. A browser does not say how much memory a page may take, so the app has to go by what little it says and by what happened last time.

## What Changes

- **The grid is set beside the seed and the size**, in the World panel and on the welcome card: the number of cells along the longer side of the world. It is the grid resolution parameter that worlds already have. The same seed, size and grid give the same world on every device.
- **Its first value suits the device.** It is the one usual for the size - 256 for a region, 512 for a continent, 1536 for a planet - but no more than 768 on a weak device: one whose browser reports very little memory, or a phone or tablet with at most two cores. In Safari on a simulated iPhone a planet on 768 cells peaks at 1.0 to 1.1 GB instead of 1.4 to 1.6, and generates in about 6 s instead of 10 to 11.
- **A crash is noticed.** When the page was closed by the browser while a planet was being made or first drawn, the next visit says so, and 768 is the most suggested from then on, until a finer planet has been made there without trouble.
- **Never silently.** A lowered suggestion says why and gives the usual value. Any value can be typed over it.

Regions and continents keep their usual grid everywhere, which is below 768 already. Saved and imported worlds keep the grid they were made with.

## Capabilities

### New Capabilities

- `device-adaptation`: setting the grid of a new world beside its seed, suggesting one that suits the device, and noticing when a world was too much for it.

### Modified Capabilities

None. The world model's defaults and the determinism of generation stay as specified; the editor writes the grid into a new world, as it does the settings of Detail.

## Impact

- **Code:** a module for the choice and one for noticing a crash, under `src/lib/editor/`. `editorStore.svelte.ts` (new worlds, runs), `MapView.svelte` (the first drawing), `Welcome.svelte`, `WorldPanel.svelte`, both catalogues.
- **Storage:** two small entries in the browser's local storage. Nothing leaves the browser.
- **File format:** unchanged.
- **Not in this change:** making a world coarser that is already saved, making the skeleton index of a tile worker smaller, fewer control points, and a speed test of the device.
