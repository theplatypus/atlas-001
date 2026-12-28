# Measurements for `spherical-grid`

Taken on v0.21.0 (`before`), when planets stopped at 85 degrees of latitude.

- `hashes-before.json`: `npm run hashes`, all three presets, recorded again on
  v0.23.0. The change `connect-lakes` came in between and made every lake one
  body of water, which moves the lakes and what follows from them in every world.
  All other figures and pictures here are from before it, on both sides.
- `bench-before.txt`, `bench-before-threads.txt`: `npm run bench` three times,
  inline and with `--threads`.
- `bench-after.txt`, `bench-after-threads.txt`: the same once planets had moved,
  taken in turn with v0.21.0 on the same day.
- `tiles-before.txt`: the tile medians of `tests/e2e/terrain3d.spec.ts`.
- `planets-before.json`: `scripts/planet-stats.ts`, what the bench planets hold.
- `before/`: `scripts/screenshots-planet.mjs`. On the globe, relief runs in
  streaks from 85 degrees to the pole, and the biome map has a bare disc there.

## The polar layer, tried on the real app

`polar-layer/` holds the trial of a MapLibre custom layer that covers each cap
above 85.05 degrees (`trial-cap.js`), at both poles, with 3D relief on and off,
with the sky on and off, and while the map turns and tilts. **It works.** Without
relief this was measured: of 166,000 screen points past 85.05 degrees none was
left uncovered, and none short of it was painted. With relief it was judged by
eye, from the screenshots.

What it takes:

- The layer comes after every layer MapLibre drapes over the relief. One between
  them would split the drape in two, and the second would draw its streaks again.
- Places are projected by MapLibre's own shader code, which it hands to custom
  layers: `interpolateProjection` without relief, which also hides the far side,
  and `interpolateProjectionFor3D` with it.
- With 3D relief, MapLibre closes each pole with a cone, from the height of the
  ground at 85.05 degrees down to 0 at the pole. Ground lower than the cone would
  be hidden by it. So the cone is drawn first, unseen, into the stencil, and the
  depth under it put back to the far plane; ground in front of it still hides
  the cap. The cone is brought nearer the eye in depth alone: lifting it for real
  shifts it on the screen and leaves a ragged rim.

The dark ring round the trial cap is not a gap. Planets stopped at 85.00 degrees
and the tiles at 85.05, so the shapes of the map ended there.

## The same planets on the cube-sphere

`planets-after.json` is `scripts/planet-stats.ts --bands`: the bench planets once
every stage had moved. Below 85 degrees, before and after:

|                              | bench-1              | bench-2              | bench-3              |
| ---------------------------- | -------------------- | -------------------- | -------------------- |
| Land, share of the ground    | 39.7% → 39.7% (+0%)  | 35.3% → 35.2% (-0%)  | 40.1% → 39.6% (-1%)  |
| Rain on land, mm a year      | 979 → 986 (+1%)      | 964 → 979 (+2%)      | 929 → 960 (+3%)      |
| River reaches                | 7,087 → 4,898 (-31%) | 6,482 → 3,886 (-40%) | 7,291 → 4,307 (-41%) |
| River ends                   | 1,634 → 1,250 (-24%) | 1,702 → 1,154 (-32%) | 1,924 → 1,383 (-28%) |
| River ends at the map's edge | 7 → 0 (-100%)        | 14 → 0 (-100%)       | 8 → 0 (-100%)        |
| Lakes                        | 89 → 89 (+0%)        | 99 → 109 (+10%)      | 106 → 98 (-8%)       |
| Lake area, million km²       | 4.27 → 2.71 (-37%)   | 3.44 → 3.20 (-7%)    | 4.09 → 5.12 (+25%)   |

What moved by more than 15%:

- **River reaches and river ends.** A river starts where enough cells drain, and
  a cell of the raster shrinks with the cosine of the latitude, so the same
  threshold was reached on less and less ground towards the poles. A cell of the
  cube-sphere counts for the ground it covers. Reaches for every million km² of
  land, by belts of latitude:

  |                 | 0-15° | 15-30° | 30-45° | 45-60° | 60-75° | 75-90° |
  | --------------- | ----- | ------ | ------ | ------ | ------ | ------ |
  | bench-1, before | 34    | 15     | 30     | 44     | 66     | 145    |
  | bench-1, after  | 30    | 13     | 23     | 34     | 26     | 20     |
  | bench-2, before | 38    | 12     | 21     | 51     | 81     | 93     |
  | bench-2, after  | 33    | 13     | 15     | 28     | 23     | 13     |
  | bench-3, before | 50    | 19     | 20     | 44     | 60     | 54     |
  | bench-3, after  | 41    | 16     | 16     | 25     | 19     | 11     |

  Before is 1.2, 1.1, 1.3, 1.6, 3.0 and 6.6 times after, belt by belt; one over the
  cosine of the latitude at their middles is 1.0, 1.1, 1.3, 1.6, 2.6 and 7.7.
  The tenth or so left over near the equator has no cause found.

- **River ends at the map's edge.** A planet no longer has one.
- **Lake area on bench-1 and bench-3.** Most of it is in a few large basins,
  which form in other places on another grid. Over eight more seeds (`la` to
  `lh`) the mean is 3.96 million km² before and 3.90 after, in 99 and 93 lakes.

## Speed and size

The median of three runs of `npm run bench`, v0.21.0 and the cube-sphere in turn:

|           | Inline                 | With `--threads`       |
| --------- | ---------------------- | ---------------------- |
| Region    | 1,444 → 1,412 ms (-2%) | 1,286 → 1,292 ms (+0%) |
| Continent | 2,122 → 2,109 ms (-1%) | 1,801 → 1,789 ms (-1%) |
| Planet    | 8,219 → 8,348 ms (+2%) | 5,652 → 5,922 ms (+5%) |

With threads the planet is 4.8% slower, just within the 5% allowed. The skeleton
adds most, 216 ms. Much of that is bench-3, whose river network now falls on the
next finer spacing and has 112,000 points where it had 88,000; bench-2 has fewer
than before and is no slower.

A bench planet saves as 40.7 MB (`npm run world-size -- planet`).
