# Tasks

After each group, `npm test`, `npm run check` and `npm run lint` pass.

## 1. Baseline

- [ ] 1.1 Record `npm run hashes`, `npm run hashes -- --saved` and `npm run bench` under `docs/spherical-regions/`, with a screenshot of the `bench-1` planet's region borders at 75° N, zoom 5, and of the globe seen from above the north pole. Verify that the hash files hold every stage of the three presets.
- [ ] 1.2 Add a planet saved by today's build as a recipe, with a moved control point, a land override and a moved river node, to `tests/unit/fixtures/`, with its hashes. Verify that a test loads it, regenerates it and finds the same hashes.

## 2. The spherical diagram

- [ ] 2.1 Implement `sphericalDelaunay` in `geometry/sphericalVoronoi.ts` (design §1). Verify with unit tests on 4, 10, 1,000 and 4,000 random sites, with a site at each pole, that there are 2n − 4 triangles, every circumcircle is empty and cell areas add up to 4π within 1e-9; and that coinciding sites leave one without a cell.
- [ ] 2.2 Implement the nearest-site walk (design §5). Verify with a unit test that it agrees with a search of every site at 20,000 random places, from any starting site, poles and antimeridian included.
- [ ] 2.3 Implement clipping at a latitude (design §3) and spherical centroids (design §4). Verify with unit tests that a cell cut by the limit, a cell round a pole and a cell across the antimeridian each have the area worked out on the sphere to within 0.01%.

## 3. Regions on a planet

- [ ] 3.1 Add the "Planet borders" setting to the regions stage, with its place in `paramLayout.ts` and its section in `wiki/pages/land.md`, and fill it in as "On the flat map" in `migrateLoaded` and `scripts/hashes.ts --saved`. Verify that `paramLayout.test.ts` and `wiki.test.ts` pass, and that the hashes match the baseline with the setting on "On the flat map".
- [ ] 3.2 Build the diagram, its relaxation and its curved borders on the sphere (design §2 to §4), for a planet set to "On the sphere". Verify the `regions` scenarios "Borders on the great-circle bisector", "The planet is tiled once", "A region round a pole" and "Cells at high latitude are not stretched", and "Neighbours share their border exactly" and "No crossings at full settings" on a planet.
- [ ] 3.3 Check the stages that read region shapes on such a planet: the region raster, the plates, and the tectonic boundaries across the antimeridian. Verify that `planet.test.ts`, `plates.test.ts` and `regionBorders.test.ts` pass, and that every cell has a region.

## 4. Region statistics

- [ ] 4.1 Use the nearest-site walk in the height and climate row kernels on a planet built on the sphere, passing its arrays as shared data. Verify the `regions` scenarios "Statistics match the ground" and "Across the antimeridian", and that a planet's hashes are the same inline and with `--threads`.

## 5. Finish

- [ ] 5.1 Compare with the baseline: verify that `npm run hashes` is unchanged for the region and continent presets, with "Planet borders" at either value ("Bounded worlds keep their regions"), that `--saved` is unchanged for all three, and that both `world-model` scenarios pass with the fixture of task 1.2, whole and as a recipe.
- [ ] 5.2 Run `npm run bench`. Verify that no preset is slower than its baseline by more than 3%, and record the new planet hashes and timings.
- [ ] 5.3 Record the screenshots of task 1.1 again, and run `npm run test:e2e`. Verify that borders and coasts show no break at the antimeridian.
- [ ] 5.4 Update "What a planet still approximates" and the layout list in `README.md`. Verify that it no longer says the Voronoi diagram is built in the Mercator plane on a planet, and that `openspec validate spherical-regions --strict` passes.
