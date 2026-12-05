# Tasks

## 1. The curve

- [x] 1.1 Add `terrainExaggeration(zoom)` beside `reliefExaggeration` in `src/lib/rendering/fieldImage.ts`: `clamp(2^((12 − zoom) / 1.8), 1, 10)` (the first curve, capped at 5×, was replaced at the user's choice; see design.md). Add unit tests checking that it:
  - never rises with zoom;
  - stays within 1 and 10;
  - is 1 from zoom 12 in;
  - is at least 3 at the zoom a region preset opens at;
  - changes by less than a fifth per quarter zoom level.

  Verify with `npx vitest run` on the new test.

## 2. Following the zoom

- [x] 2.1 In `MapView.svelte`, set the terrain with `terrainExaggeration(map.getZoom())` when 3D relief is turned on or the DEM source is rebuilt. While it is on, add a `zoom` handler that updates `map.terrain.exaggeration` and `map.terrain.options.exaggeration` when the value changes and triggers a repaint; remove the handler when 3D relief is turned off. Verify in the browser:
  - `getTerrain().exaggeration` follows the zoom;
  - `queryTerrainElevation` scales with it;
  - zooming over a range in 3D shows no jump.
- [x] 2.2 If the direct update misbehaves (camera bobbing, stale picking or elevation queries), switch to the fallback in design.md decision 2 and re-check the same three things.

## 3. Removing the control

- [x] 3.1 Remove the Exaggeration range input from `MapLayers.svelte` and `terrainExaggeration` from the editor store. Verify that `npm run check` and ESLint pass, and that the layers menu shows "3D relief" alone.

## 4. Tests and docs

- [x] 4.1 Update `tests/e2e/terrain3d.spec.ts`:
  - the menu offers no `terrain-exaggeration` control, on or off;
  - at two zooms, `getTerrain().exaggeration` equals the curve, and the summit's raised height scales in proportion;
  - changing the exaggeration alone builds no DEM tile;
  - `tiltedOverSummit` relies on its zoom's own 10×, and the drag test's tolerance is what two pixels cover where the point is released (see design.md, Tests).

  Verify that the file's tests all pass.

- [x] 4.2 Take before and after 3D screenshots over the highest range at zooms 4, 6, 9 and 12, on a region and a planet, and send them to the user. Verify by eye that ranges stand out from afar and look true to scale up close. Tune the curve's constants within the spec's bounds if needed.
- [x] 4.3 Update `README.md`: the display paragraph says the exaggeration follows the zoom, with no control. Verify that `npm run check`, ESLint and Prettier (excluding `.claude/worktrees`), `npx vitest run` and the full e2e suite (`CI=1`) all pass.
- [x] 4.4 Run `openspec validate auto-3d-exaggeration --strict`. Verify that it passes.
