# Proposal

## Why

A map without names is a terrain study. Nothing in the app can be named: not the world, which is called after its seed for good, nor anything on it. The place details head a region with its internal identifier, and call every lake just a lake. Names are what turn a generated world into someone's world.

## What Changes

- **Name the world.** The World panel shows its name, which can be changed. Exported files are named after it.
- **Name places.** "Name this place" in the details of a dropped pin adds a label there. A label has a text, a kind (place, land or water) that sets its look, and one of three sizes that decide how far out it shows.
- **Edit labels on the map.** Clicking a label selects it; a selected label can be dragged, changed or removed.
- **A "Labels" choice in the layers menu**, on by default.
- **Names are edits:** kept in the edit log, so they are in world files and recipes, survive regeneration and can be undone.
- **Letters of most European languages**, Greek and Cyrillic included. The app ships its own font, which today has Western European letters only.

## Capabilities

### New Capabilities

- `place-labels`: naming places on the map and how labels look, show and are edited.

### Modified Capabilities

- `world-edits`: the edit log gains naming the world, and adding, changing, moving and removing a label.
- `editor-session`: exported files are named after the world.

## Impact

- **Code:** `model/edits.ts`, `model/applyEdit.ts` and a small module that reads the labels from the edit log. `MapView.svelte`, `MapLayers.svelte`, `placeDetails.ts`, `GraphInspector.svelte` and `WorldPanel.svelte`.
- **Font:** `scripts/build-glyphs.mjs` builds more ranges of the same Noto Sans file. The present one is 83 KB, and a range is only fetched when a label needs it.
- **File format:** unchanged. A build from before this change opens such a world and ignores its labels.
- **Not in this change:** generated names, labels bent along rivers or ranges, names that follow a river or region when it changes, choice of font or colour, Arabic, Hebrew, Chinese, Japanese and other scripts.
- **Order:** after `undo-edits`, so that labels can be undone from the start.
