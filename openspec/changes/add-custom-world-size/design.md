# Design

## Context

The size is chosen through `editor.worldPreset`, a preset id bound to two `<select>`s - the World panel's (`world-size`) and the welcome card's (`welcome-size`) - and turned into an extent by `editor.presetExtent` when a world is created. `createWorld` already derives resolution, control point count and plate count from any extent, and a world stores its own extent, so nothing below the editor depends on the extent being a preset. Whether a world wraps is derived from its width (`spansGlobe`), which is why custom footprints stop at 359 degrees: at 360 they would silently become planets with an arbitrary latitude band.

## Goals / Non-Goals

**Goals:**

- One function owns the custom footprint rules, so the limits in the spec are enforced in one place and testable without the UI.
- The World panel and the welcome card show and edit the same size, always.
- The size control reflects the world on the map after an import, not only the last choice made.

**Non-Goals:**

- Footprints crossing the antimeridian, or wrapping bands narrower than the globe.
- Remembering a custom size across page reloads.
- Picking the footprint by drawing a rectangle on the map.

## Decisions

**A pure footprint builder in the world model.** `customExtent({ width, height, centerLon, centerLat })` in `world.ts` clamps width to 5-359 and height to 5-170, then slides the centre just enough to keep the footprint within ±180 by ±85, returning a `WorldExtent`. Its inverse, `footprintOf(extent)`, gives width, height and centre back, and `presetMatching(extent)` names the preset an extent equals, if any. Clamping rather than rejecting keeps the editor simple - every input yields a valid world - and the control shows the clamped result so nothing is hidden. *Alternative:* validate in the component and refuse bad input; rejected because both entry points would need the rules and they would drift.

**Keep `worldPreset`, add `'custom'` and `customSize`.** The store keeps `worldPreset` as the selected id, now also accepting `'custom'`, plus a `customSize` state holding width, height and centre. `presetExtent` returns `customExtent(customSize)` when the id is `'custom'`. A `selectSize(id)` method seeds `customSize` from the footprint of the size selected before when switching to Custom. *Alternative:* replace both with a single tagged union; rejected because every existing binding and test selecting a preset by value would change for no behavioural gain.

**One shared size control.** A `SizePicker.svelte` component holds the select and, for Custom, four number inputs and a line stating the footprint actually used ("90 × 30°, 15°S–15°N, 45°W–45°E"). Both the World panel and the welcome card render it, bound to the store, so they cannot disagree. Test ids stay `world-size` / `welcome-size` for the select (passed in), with `size-width`, `size-height`, `size-lat`, `size-lon` for the inputs.

**Follow the world after import.** After `importJson`, the store sets `worldPreset` to `presetMatching(extent)` or, failing that, to `'custom'` with `customSize = footprintOf(extent)`. Generating a world already uses the selection, so after generation the control and the world agree by construction.

## Risks / Trade-offs

- [A footprint of 5 × 5 degrees gets the minimum resolution of 64 cells and 20 control points, coarse for so small a world] → Accepted: those minimums exist so stages have enough to work with; the pipeline panel still allows raising them.
- [Very elongated footprints (359 × 5) put few cells across the short axis, since resolution counts the longer axis] → Accepted and visible; the resolution parameter can be raised.
- [Floating-point extents from imports may miss an exact preset match] → `presetMatching` compares with a small tolerance.

## Migration Plan

None. No stored format changes; worlds saved before this change load as they did, and one at a non-preset extent now shows as Custom.
