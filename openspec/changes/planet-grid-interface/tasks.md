# Tasks

After every task, `npm run hashes` matches the baseline of task 1.1 for the three presets, planet included. After each group, `npm test`, `npm run check` and `npm run lint` pass.

## 1. Baseline

- [x] 1.1 Record `npm run hashes -- --contents` for the three presets, and `npm run bench` inline and with `--threads`, three runs each, under `docs/planet-grid-interface/`. Verify that repeating the hashes gives the same file, inline and with `--threads`.

## 2. The grid

- [x] 2.1 Add `FieldGrid`, `GridSpec` and `gridOf` in `fields/grid.ts`, and `LonLatGrid` in `fields/lonLatGrid.ts` (design §1 to §5). Verify with unit tests, on a region, a high-latitude custom world and a planet, that it gives the same cell widths, areas, neighbours, step lengths, cells and bilinear reads as `gridGeometry`, `stepLength`, `receiverOf`, `cellAt`, `sampleGrid` and `ScalarField.sample`, bit for bit, at 10,000 places including both edges.
- [x] 2.2 Give `ScalarField` a `grid`, and route `sample` and `sampleNormalized` through it, clamping as today. Verify that `serialization.test.ts`, `worldFile.test.ts` and `planet.test.ts` pass unchanged.
- [x] 2.3 Read and write the optional `grid` of a field in both file formats (design §5). Verify the three `world-model` scenarios, and that a region, a continent and a planet saved before and after this task give the same bytes, the export time aside.

## 3. Shared kernels

- [x] 3.1 Move the readers onto `locate`: `sampleGrid`, `preclimateSampler`, `sampleBilinear`, `resample.ts` and the half-resolution land reader. Verify with the unit tests of each and the hashes.
- [x] 3.2 Move the row kernels onto panels (design §3): `distanceField.ts`, `vector/smooth.ts`, `skeleton/blur.ts`, `vector/contour.ts` and `regionRaster.ts`. Verify that `distanceField.test.ts`, `exactKernels.test.ts` and `contour.test.ts` pass, and that hashes match with `--threads` too.
- [x] 3.3 Move the routing kernels onto neighbours and steps (design §2): `computeFlow.ts` and `mfd.ts`. Verify that `flowRouting.test.ts` passes and that the flow stage is at most 3% slower than the baseline on a planet.
- [x] 3.4 Move `deposition.ts`, `computeWater.ts` and `climate/lakes.ts`. Verify that `deposition.test.ts` and `water.test.ts` pass, and that the height and water stages are at most 3% slower on a planet.

## 4. Stages

- [x] 4.1 Move the land: `landMask.ts`, `land.ts`, `continentalIslands.ts` and `closedEdges.ts`. Verify that `continentalIslands.test.ts` and `landFromElevation.test.ts` pass.
- [x] 4.2 Move the plates' relief: `tectonics.ts`, `intraplate.ts`, `hotspots.ts` and `lattice.ts`. Verify that `plates.test.ts` and `intraplate.test.ts` pass.
- [x] 4.3 Move the skeleton: `domain.ts`, `points.ts`, `fields.ts`, `burn.ts`, `graph.ts`, `extract.ts`, `evaluate.ts`, `generate.ts` and `preclimate.ts`. Verify that the skeleton and `preclimate.test.ts` tests pass.
- [x] 4.4 Move the height: `computeHeight.ts`, with `cutChannels`, `keepIslands` and `halfLandRows`, and `landTerrain.ts`. Verify that the height stage is at most 3% slower on a planet, inline and with `--threads`.
- [x] 4.5 Move the climate and biomes: `computeClimate.ts` on a `LonLatGrid`, `steps/climate.ts`, `biomes.ts` and `biomeMap.ts`. Verify that `climate.test.ts` and `biomes.test.ts` pass.
- [x] 4.6 Move flow, water, rivers and the traced shapes: `steps/flow.ts`, `steps/water.ts`, `steps/rivers.ts`, `coastline.ts` and `relief.ts`. Verify that the river tests, `riverNetworkPlanet.test.ts` included, pass.

## 5. Detail, tiles and views

- [x] 5.1 Give `DetailField` its grid spec, and move `bicubic.ts`, `detail.ts`, `valleys.ts`, `detail/rivers.ts` and `detail/lakes.ts`. Verify that `zoomDetail.test.ts`, `closeZoomWater.test.ts` and `closeZoomSediment.test.ts` pass.
- [x] 5.2 Move `rendering/fieldImage.ts`, `rendering/contours.ts`, the tiles and `editor/describe.ts`. Verify that `tiles.test.ts` passes, that the tile budgets of `terrain3d.spec.ts` hold, and that a planet's relief tile and far-zoom image are the same bytes as before.

## 6. Finish

- [x] 6.1 Remove the helpers nothing uses any more, and add the guard test (design §7). Verify that the test fails when a use of `wrapColumn` is added to a stage, and passes without it.
- [x] 6.2 Run the benchmark three times, inline and with `--threads`, and add it to `docs/planet-grid-interface/`. Verify that no preset is more than 3% slower than the baseline.
- [x] 6.3 Update the layout list in `README.md`. Verify that `npm run test:e2e` and `openspec validate planet-grid-interface --strict` pass.
