# Tasks

## 1. Footprint rules in the world model

- [x] 1.1 Add `customExtent({ width, height, centerLon, centerLat })` to `src/lib/world/model/world.ts`, clamping width to 5-359 and height to 5-170 and sliding the centre to keep the footprint within ±180 by ±85; verify with unit tests covering the spec's long-thin, near-pole and out-of-range scenarios and that the result never spans the globe
- [x] 1.2 Add `footprintOf(extent)` and `presetMatching(extent)` (tolerant comparison) next to it; verify unit tests round-trip every preset and a custom footprint, and that a non-preset extent matches none
- [x] 1.3 Verify detail follows a custom footprint: a unit test creating a world at twice the region preset's area gets about twice its default control points

## 2. Size state in the editor store

- [x] 2.1 Let `worldPreset` accept `'custom'`, add `customSize` state (width, height, centre) and make `presetExtent` resolve it through `customExtent`; verify `npm run check` passes and generating with Custom selected creates a world at the custom extent
- [x] 2.2 Add `selectSize(id)`, seeding `customSize` from the footprint of the previously selected size when switching to Custom; verify by the e2e scenario "Custom starts from the previous size" (task 4.3)
- [x] 2.3 After `importJson`, set the size selection from the imported extent (matching preset, else Custom with its footprint); verify by the e2e scenario for an imported world (task 4.4)

## 3. Shared size control

- [x] 3.1 Create `src/lib/editor/components/SizePicker.svelte`: the preset/Custom select (test id passed in) and, for Custom, width, height, latitude and longitude inputs (`size-width`, `size-height`, `size-lat`, `size-lon`) plus a line stating the footprint actually used; verify `npm run check` and lint pass
- [x] 3.2 Use it in `WorldPanel.svelte` (`world-size`) and `Welcome.svelte` (`welcome-size`), replacing their selects; verify existing e2e tests that select presets by value still pass

## 4. End-to-end checks

- [x] 4.1 E2e: choose Custom in the World panel, enter 90 × 30, generate, and check the world's extent is 90 by 30 degrees around the centre
- [x] 4.2 E2e: choose Custom on the welcome card, enter a size, use "Generate a world", and check the world's extent and that the World panel shows the same custom size
- [x] 4.3 E2e: select Continent then Custom and check the inputs show 120, 80, latitude 30, longitude 0; enter latitude 80 with height 40 and check the footprint line reads 45°N–85°N
- [x] 4.4 E2e: export a world generated at a custom size, reload, import it, and check the size control shows Custom with that footprint
- [x] 4.5 Run the full unit and e2e suites and `openspec validate add-custom-world-size --strict`; all pass

## 5. Documentation

- [x] 5.1 Update the README's size description ("Size" in editor interactions) to mention Custom and its limits; verify the text matches the spec
