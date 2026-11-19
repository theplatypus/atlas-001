# Proposal

## Why

Contour lines show the shape of the relief, but not its height: a reader cannot tell a 1,000 m line from a 3,000 m one without the pin. Topographic maps label their index contours with their height, and this map has no text at all yet, because MapLibre needs font glyphs to draw any.

## What Changes

- **Index contours carry their height.**
  - Every index contour (every fourth line) is labelled with its height along the line, in metres as a plain number, as on topographic maps (`1500`).
  - The labels are drawn upright, repeated along long lines, never overlapping one another, in the contour's colour (brown on land, blue at sea, where depths are shown as positive numbers) with a light halo.
  - They are drawn at far zoom and at close zoom alike, and over any map with contours, in 2D and in 3D.
- **A "Contour heights" option in the layers menu.** It sits beside the contour interval and style, is on by default, and is only offered while contours are shown. Turning it off removes the labels without retracing anything.
- **Labels come from whole lines.** Contours are split into stretches by how they face the light, for the illuminated style, and those stretches are too short to carry a label. Labels are placed on the index lines as whole lines, drawn only by the label layer.
- **Font glyphs ship with the app.**
  - One open-licence font (Noto Sans Regular, SIL Open Font License) is converted once to MapLibre glyph files for the Latin-1 range and served from the app's static files, with its licence.
  - The map never asks another origin for fonts, so labels work offline.
  - A small script regenerates the glyph files.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `vector-map`: a new requirement, "Contour heights": which lines are labelled, how, when, and that glyphs are served by the app itself.
- `map-view`: "Layers menu on the map" adds the "Contour heights" option beside the contour interval and style.

## Impact

- **Code:**
  - `src/lib/rendering/contours.ts` (far zoom) and `src/lib/rendering/tiles/vectorTile.ts` (close zoom): whole index lines as label features;
  - `src/lib/editor/components/MapView.svelte`: `glyphs` in the map style, a `contour-label` symbol layer and its close-zoom twin, toggling;
  - `editorStore.svelte.ts`: a `contourLabels` preference, beside the contour style;
  - `MapLayers.svelte`: the checkbox.
- **New files:**
  - `static/glyphs/Noto Sans Regular/0-255.pbf` and the font's `OFL.txt`;
  - `scripts/build-glyphs.mjs`.
- **Dependencies:** none added at runtime. The script uses `@mapbox/tiny-sdf` and `pbf` (already installed with MapLibre, made explicit dev dependencies) and Playwright's Chromium for its canvas. Building the glyphs needs the font file once, downloaded at apply time with the user's approval.
- **Tests:**
  - unit tests: label features (whole index lines only, at both zooms) and the glyph file's content;
  - e2e tests: labels rendered with the right heights, the toggle, and no font request to another origin.
- **Not affected:** contour tracing and styles, saved worlds, the pipeline.
