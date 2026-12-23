# Tile timings: water and light at close zoom

Median time to build one tile, from the budget test in
`tests/e2e/terrain3d.spec.ts` ("relief, vector and elevation tiles build
within budget over the highest range").

## Before this change

Commit `2518d51`, three runs in a row on the same machine:

| Run | DEM (ms) | Relief (ms) | Vector (ms) | Test                                  |
| --- | -------- | ----------- | ----------- | ------------------------------------- |
| 1   | 0.9      | 303.7       | not reached | failed: relief over its 300 ms budget |
| 2   | 0.9      | 274.5       | 80.2        | passed                                |
| 3   | 1.0      | 279.8       | 87.9        | passed                                |

The machine was busy during these runs (load average around 20), and other
commands of this work ran during the first. So the unchanged app is already
near its relief budget here, and once went over it. Compare with the "after"
figures only when both were taken back to back.

## After this change, and before it again

Taken on 2026-12-22 back to back: three runs with the change, then three of
commit `2518d51`, with the load average between 6 and 12. It rose to about 28
in the last run, which timed out before it measured anything.

| Run | Version | DEM (ms) | Relief (ms) | Vector (ms) | Test              |
| --- | ------- | -------- | ----------- | ----------- | ----------------- |
| 1   | after   | 0.4      | 221.8       | 69.8        | passed            |
| 2   | after   | 0.3      | 227.8       | 68.3        | passed            |
| 3   | after   | 0.3      | 226.0       | 68.3        | passed            |
| 4   | before  | 0.7      | 237.1       | 71.5        | passed            |
| 5   | before  | 0.5      | 235.1       | 75.0        | passed            |
| 6   | before  | -        | -           | -           | timed out loading |

Every median is within the test's budget and no higher than before. Two things
differ in what is measured: the test runs in 3D relief, where relief tiles are
now built without shading, and each elevation tile is asked for twice, once
for the ground and once for its light, the second time from the worker's cache.

Turning the map in 3D relief, zoom 9 over the highest range, on an Apple M3 Pro
(Metal): 8 ms a frame at the median and 9 to 10 ms at the 95th percentile, with
the light and without it.
