# Proposal

## Why

Worlds can only be one of three fixed sizes - a 60 x 40 degree region, a 120 x 80 continent or the whole planet - always on the same footprint. Someone who wants a long thin archipelago, a small island, or a region at the equator or near the pole has no way to ask for it, even though everything downstream (resolution, control points, plates, climate) already adapts to any extent.

## What Changes

- The size choice gains a **Custom** option next to Region, Continent and Planet, in the World panel and on the welcome card.
- Choosing Custom reveals four inputs: **width** and **height** in degrees, and the **centre** as latitude and longitude. They start from the footprint of the preset that was selected, so Custom begins as an editable copy of it.
- A custom size is always a bounded region: width from 5 to 359 degrees, height from 5 to 170 degrees, and the footprint kept within ±180 degrees of longitude and ±85 degrees of latitude - the centre is moved, not the size changed, when the footprint would cross a limit. A whole planet stays the Planet preset.
- "Generate new world", the dice and "Generate a world" all build the world at the custom footprint when Custom is selected; detail defaults (resolution, control points, plates) follow from it as they already do for presets.
- The current world's footprint is shown in the size control, so the size of a world loaded from a file is visible even when it matches no preset.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-model`: the size requirement covers custom footprints alongside the three presets, with their limits.
- `editor-session`: choosing a size - preset or custom - in the World panel and on the welcome card, and generating at it.

## Impact

- `src/lib/world/model/world.ts`: a function building and validating a custom extent from width, height and centre (next to `WORLD_PRESETS`).
- `src/lib/editor/stores/editorStore.svelte.ts`: the selected size becomes a preset id or `custom` with custom dimensions; `presetExtent` resolves either.
- `src/lib/editor/components/WorldPanel.svelte`, `Welcome.svelte`: a shared size control with the custom inputs.
- Tests: unit tests for the extent builder, e2e for generating at a custom size from both entry points.
- No change to the world format: a world already stores its own extent, so saved worlds are unaffected.
