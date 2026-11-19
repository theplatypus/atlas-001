# Tasks

## 1. Glyphs

- [x] 1.1 Ask the user's approval to download Noto Sans Regular (TTF, from the Noto project's release) into the scratchpad, and record its URL and SHA-256. Verify that the file's checksum matches what the script will check.
- [x] 1.2 Add `@mapbox/tiny-sdf` and `pbf` as dev dependencies at the installed versions. Write `scripts/build-glyphs.mjs` (Playwright Chromium, FontFace, TinySDF at size 24, buffer 3, radius 8, cutoff 0.25, MapLibre's metric conversion, glyph protobuf with `pbf`, checksum check). Run it to write `static/glyphs/Noto Sans Regular/0-255.pbf`, and add the font's `OFL.txt`. Verify with a unit test that decodes the file: stack name, range, and digits 48–57 present with bitmaps of `(width + 6) × (height + 6)`.

## 2. Label features

- [x] 2.1 In `contours.ts`, add one whole-line label feature per index level (`label: true`, `level`, `kind`, `height = |level|`). Verify with a unit test that only index levels get one, and that its lines cover exactly that level's traced lines.
- [x] 2.2 In `vectorTile.ts`, add the unsplit simplified index chains to the `contours` layer with the same properties. Verify with a unit test on a tile over the highest range: label features exist for index levels only, and the existing seam and contour tests still pass.

## 3. Map and menu

- [x] 3.1 In `MapView.svelte`, add the `glyphs` URL (built from the origin and `base`), the filter that keeps label lines out of `contour-line`, the `contour-label` symbol layer (layout and paint as in design.md decision 3), its entry in `DETAIL_TWINS`, and visibility following `showContours && contourLabels`. Verify in the e2e tests (3.3).
- [x] 3.2 Add `contourLabels` (default true) to the editor store beside `contourStyle`, and the "Contour heights" checkbox (`data-testid="contour-labels"`) in `MapLayers.svelte` under the interval and style, only while contours are shown. Verify with `npm run check` and the e2e tests.
- [x] 3.3 Add `tests/e2e/contourLabels.spec.ts`:
  - labels at far and close zoom read index heights, digits only;
  - unchecking hides them while the contour lines stay the same;
  - the checkbox shows only while contours are shown;
  - labels appear in both contour styles, on the globe and in 3D relief;
  - every glyph request goes to the app's origin, and there are no console errors.

  Verify that the spec passes.

## 4. Whole-change checks

- [x] 4.1 Take relief-map screenshots with labels at zooms 6, 9 and 12, and in 3D, and send them to the user. Verify by eye that labels sit centred on their lines, upright, readable over the relief, and do not crowd.
- [x] 4.2 Update `README.md`: contour heights in the layers menu paragraph, and the bundled font with its licence and how to rebuild the glyphs. Verify that `npm run check`, ESLint and Prettier (excluding `.claude/worktrees`), `npx vitest run` and the full e2e suite all pass.
- [x] 4.3 Run `openspec validate contour-labels --strict` and verify that it passes.
