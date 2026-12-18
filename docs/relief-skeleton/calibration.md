# Relief skeleton: calibration

The skeleton's constants are calibrated against real mountain ranges: the bands, their sources, the results before and after the tuning and the constants that came out of it are under "Real ranges". The earlier comparison with the mountain lab, which set the first constants, follows under "The mountain lab" as a reference.

## Real ranges

This part records the change `calibrate-relief-skeleton`: the skeleton measured against real mountain ranges rather than the lab. `npm run calibrate` prints every measure, its band and its source, and fails when a gated median leaves its band. The measures are defined in `src/lib/world/skeleton/geomorphometry.ts`, the bands in `src/lib/world/skeleton/calibration.ts`.

### Baseline

Taken on 2026-12-17, before any change, on a machine with a load average of about 4.7.

`npm run bench`, medians in ms:

| Preset    | Total | Budget | Relief stages | Skeleton | Height |
| --------- | ----: | -----: | ------------: | -------: | -----: |
| region    | 1,323 |  1,000 |         1,053 |      520 |    416 |
| continent | 2,561 |  2,000 |         1,677 |      615 |    660 |
| planet    | 8,175 |  5,000 |         4,320 |      884 |  1,892 |

The region and the continent already miss their budgets before this change, on this machine.

Tiles, from `tests/e2e/terrain3d.spec.ts` (budgets 300 ms for relief and elevation, 120 ms for vector):

| Tiles     | Count | Median (ms) | Max (ms) |
| --------- | ----: | ----------: | -------: |
| elevation |    67 |         1.1 |    1,299 |
| relief    |   207 |       288.2 |    2,775 |
| vector    |    52 |        88.5 |      212 |

Stored anchors on the calibration worlds:

| World             | Valley anchors | Ridge anchors | Streams by order        |
| ----------------- | -------------: | ------------: | ----------------------- |
| region bench-1    |         36,664 |        18,172 | 16104/3133/753/157/33/3 |
| region bench-2    |         22,001 |        10,466 | 9792/1863/448/102/18/3  |
| region bench-3    |         19,203 |         9,584 | 8591/1708/412/107/23/3  |
| continent bench-1 |         30,911 |        14,826 | 13777/2880/625/140/21/3 |
| continent bench-2 |         27,588 |        12,411 | 12395/2519/548/119/20/1 |
| continent bench-3 |         24,752 |        11,974 | 10949/2350/526/119/24/1 |

The highest range of region `bench-1` (stored ground 4,023 m at 8.550° E, 30.900° N), before: `real/before/zoom{10,12,14}-{2d,3d}.png`, taken by `node scripts/screenshots-range.mjs before` against the dev server.

| Zoom | 2D                             | 3D                             |
| ---: | ------------------------------ | ------------------------------ |
|   10 | ![](real/before/zoom10-2d.png) | ![](real/before/zoom10-3d.png) |
|   12 | ![](real/before/zoom12-2d.png) | ![](real/before/zoom12-3d.png) |
|   14 | ![](real/before/zoom14-2d.png) | ![](real/before/zoom14-3d.png) |

### Generations by level

With finer tributaries grown generation by generation down to a spacing of 0.4 km, the deeper ones only around the ground drawn. The first spacing is the stored valleys'; each generation shows from the level where the valleys before it lie 40 pixels apart.

| World             | Valley spacing with each generation (km)  | Shown from zoom       |
| ----------------- | ----------------------------------------- | --------------------- |
| region bench-1    | 9.76, 2.80, 1.22, 0.81, 0.51              | 9, 11, 12, 13         |
| continent bench-1 | 17.69, 5.15, 2.51, 1.64, 1.09, 0.76, 0.54 | 8, 10, 11, 12, 12, 13 |

Before the tree's tuning the region grew five generations, down to 0.47 km (9.72, 2.81, 1.40, 0.85, 0.64, 0.47, from zooms 9, 11, 12, 13, 13). After it, the second finer generation already lies 1.22 km apart rather than 1.40 km, so one fewer reaches the 0.4 km limit. Before the finer generations, two showed from zoom 10 (region) and 9 (continent).

Tiles from `tests/e2e/terrain3d.spec.ts` with the generations, before the tuning: relief median 252.7 ms, vector 73.8 ms, elevation 0.5 ms (budgets 300, 120 and 300 ms).

### Sources

Each band, its source, and what the source measured. Where only an abstract or a secondary quote was read, the line says so.

| Measure                        | Band                       | Source                                                                                                            | Value in the source                                                                                                                                                                    | Measured on                                                       |
| ------------------------------ | -------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Hack exponent                  | 0.5–0.62                   | Hack 1957, USGS Prof. Paper 294-B; Rigon et al. 1996, _Water Resour. Res._ 32, 3367                               | L = 1.4 A^0.6 (Hack); 0.57–0.60 for usual basins, 0.568 (Gray 1961); about 0.5 for the largest basins                                                                                  | Virginia–Maryland streams; many basins (Rigon read in excerpts)   |
| Bifurcation ratio              | median 3–5, each 2–7       | Horton 1945, _GSA Bull._ 56, 275; Strahler 1957, _Trans. AGU_ 38, 913                                             | 3–5 where structure does not distort the network; 2 is the least possible                                                                                                              | Textbook value                                                    |
| Half-width over outlet spacing | 1.6–2.6                    | Hovius 1996, _Basin Research_ 8, 29, quoted by Talling et al. 1997, _Basin Research_ 9, 275 (p. 275, near Fig. 5) | 1.91–2.23 over 11 orogens, mean about 2.1; fault blocks 1.41–4.06                                                                                                                      | Linear mountain belts, front to main divide                       |
| Relief within 5 km             | 1,000–2,000 m              | Montgomery & Brandon 2002, _EPSL_ 201, 481 (pp. 483–487, Figs. 3, 4, 6, 7)                                        | Mean local relief in active ranges levels off at 1,000–2,000 m; Rc = 1,500 m; above 2,000 m only where uplift is extreme                                                               | GTOPO30 (about 1 km), 10 km-diameter circles                      |
| Hypsometric integral           | 0.35–0.6                   | Strahler 1952, _GSA Bull._ 63, 1117; Pike & Wilson 1971, _GSA Bull._ 82, 1079                                     | 0.35–0.6 for mature basins; above 0.6 young; elevation–relief ratio equals the integral                                                                                                | Drainage basins (textbook value)                                  |
| Floor width exponent           | 0.25–0.45                  | Clubb et al. 2022, _Earth Surf. Dynam._ 10, 437                                                                   | 0.3 ± 0.06 (Appalachian Plateau, 30 m); 0.32 ± 0.15 (1 m lidar); cited: Alps 0.3–0.4 (Brocard & van der Beek 2006), 0.10–0.42 (Langston & Temme 2019), 0.34 (Schanz & Montgomery 2016) | Continuous floor widths along valleys                             |
| Floor width at 1,000 km²       | 0.2–2.5 km                 | Brocard & van der Beek 2006, via Clubb et al. 2022                                                                | K_v 8–160 m km^-0.8 at exponent 0.4, so about 0.13–2.5 km                                                                                                                              | Western Alps                                                      |
| Mean slope at 90 m             | 22–35°                     | Montgomery & Brandon 2002 (Fig. 1); Burbank et al. 1996, _Nature_ 379, 505 (abstract)                             | Slopes level off near 25–30°, critical slope 40° on a 10 m grid; hillslopes independent of incision rate                                                                               | Olympic Mountains, 10 m DEM; NW Himalaya                          |
| Above 45°, below 5°            | at most 10 %, at most 12 % | None: a heuristic                                                                                                 | —                                                                                                                                                                                      | —                                                                 |
| Valley density at zoom 14      | 1.2–5 km⁻¹                 | Perron et al. 2009, _Nature_ 460, 502 (Table 1); Roering et al. 2007, _Geology_ 35, 451 (secondary)               | Valley spacing 30–321 m at five sites; hillslopes about 50–250 m, so density reaches 2–10 km⁻¹                                                                                         | The upper edge is a limit of resolution at zoom 14, not of nature |
| Spacing where generations stop | 0.4 km                     | Twice a hillslope of about 200 m                                                                                  | —                                                                                                                                                                                      | A limit of resolution: real first-order valleys are finer         |

The check changed three bands before any tuning: relief within 5 km (1,000–2,000 m, was 1,200–2,500 m), the floor width exponent (0.25–0.45, was 0.3–0.5) and the floor at 1,000 km² (0.2–2.5 km, was 0.5–2.5 km).

### Before

`npm run calibrate` on the unchanged code:

#### region

| Measure                             | bench-1 | bench-2 | bench-3 | Median |      Band | Source                                                           |         |
| ----------------------------------- | ------: | ------: | ------: | -----: | --------: | ---------------------------------------------------------------- | ------- |
| Hack exponent                       |    0.61 |    0.55 |    0.61 |   0.61 |  0.5–0.62 | Hack 1957; Rigon et al. 1996                                     | in      |
| Bifurcation ratio, median           |    4.78 |    4.82 |    4.40 |   4.78 |       3–5 | Horton 1945; Strahler 1957                                       | in      |
| Bifurcation ratio, lowest           |    4.16 |    4.16 |    3.85 |   4.16 |       ≥ 2 | Horton 1945; Strahler 1957                                       | in      |
| Bifurcation ratio, highest          |    5.14 |    5.67 |    5.03 |   5.14 |       0–7 | Horton 1945; Strahler 1957                                       | in      |
| Relief within 5 km (m)              |    1550 |    1549 |    1684 |   1550 | 1000–2000 | Montgomery & Brandon 2002                                        | in      |
| (mean - min) / (max - min)          |    0.25 |    0.28 |    0.28 |   0.28 |  0.35–0.6 | Strahler 1952; Pike & Wilson 1971                                | **out** |
| Floor width exponent                |    0.43 |    0.46 |    0.40 |   0.43 | 0.25–0.45 | Clubb et al. 2022; Brocard & van der Beek 2006                   | in      |
| Floor width at 1,000 km² (km)       |    0.95 |    0.94 |    0.99 |   0.95 |   0.2–2.5 | Brocard & van der Beek 2006, via Clubb et al. 2022               | in      |
| Mean slope at 90 m, zoom 13 (°)     |    14.5 |    16.6 |    20.5 |   16.6 |     22–35 | Montgomery & Brandon 2002; Burbank et al. 1996                   | **out** |
| Share steeper than 45°              |   4.7 % |   5.8 % |  12.1 % |  5.8 % |     0–0.1 | heuristic, no direct source                                      | in      |
| Share flatter than 5°               |  29.5 % |  24.8 % |  25.2 % | 25.2 % |    0–0.12 | heuristic, no direct source                                      | **out** |
| Valley density at zoom 14 (km⁻¹)    |    1.25 |    1.41 |    1.28 |   1.28 |     1.2–5 | Perron et al. 2009; Roering et al. 2007 (upper edge: resolution) | in      |
| Valley density, zoom 14 over zoom 9 |    3.82 |    4.91 |    4.46 |   4.46 |       ≥ 3 | follows from the density band                                    | in      |
| Zooms where density falls           |    0.00 |    0.00 |    0.00 |   0.00 |         0 | follows from the density band                                    | in      |

- bench-1: hackCoefficient 0.66, hackAnchors 7867, streams 16104/3133/753/157/33/3, valleyAnchors 36664, ridgeAnchors 18172, windows 8, floors 214, densities 0.33 / 0.54 / 0.96 / 1.10 / 1.18 / 1.25, levels 5 / 6 / 7 / 8 / 9 / 10
- bench-2: hackCoefficient 1.05, hackAnchors 5189, streams 9792/1863/448/102/18/3, valleyAnchors 22001, ridgeAnchors 10466, windows 8, floors 214, densities 0.29 / 0.54 / 1.05 / 1.20 / 1.31 / 1.41, levels 5 / 6 / 7 / 8 / 9 / 10
- bench-3: hackCoefficient 0.67, hackAnchors 4464, streams 8591/1708/412/107/23/3, valleyAnchors 19203, ridgeAnchors 9584, windows 8, floors 214, densities 0.29 / 0.51 / 0.98 / 1.13 / 1.22 / 1.28, levels 5 / 6 / 7 / 8 / 9 / 10

#### continent

| Measure                             | bench-1 | bench-2 | bench-3 | Median |      Band | Source                                                           |         |
| ----------------------------------- | ------: | ------: | ------: | -----: | --------: | ---------------------------------------------------------------- | ------- |
| Hack exponent                       |    0.67 |    0.74 |    0.66 |   0.67 |  0.5–0.62 | Hack 1957; Rigon et al. 1996                                     | **out** |
| Bifurcation ratio, median           |    4.70 |    4.76 |    4.56 |   4.70 |       3–5 | Horton 1945; Strahler 1957                                       | in      |
| Bifurcation ratio, lowest           |    4.46 |    4.60 |    4.42 |   4.46 |       ≥ 2 | Horton 1945; Strahler 1957                                       | in      |
| Bifurcation ratio, highest          |    6.67 |    5.95 |    4.96 |   5.95 |       0–7 | Horton 1945; Strahler 1957                                       | in      |
| Relief within 5 km (m)              |    1556 |    1896 |    1681 |   1681 | 1000–2000 | Montgomery & Brandon 2002                                        | in      |
| (mean - min) / (max - min)          |    0.28 |    0.32 |    0.31 |   0.31 |  0.35–0.6 | Strahler 1952; Pike & Wilson 1971                                | **out** |
| Floor width exponent                |    0.44 |    0.53 |    0.46 |   0.46 | 0.25–0.45 | Clubb et al. 2022; Brocard & van der Beek 2006                   | **out** |
| Floor width at 1,000 km² (km)       |    0.94 |    0.95 |    0.90 |   0.94 |   0.2–2.5 | Brocard & van der Beek 2006, via Clubb et al. 2022               | in      |
| Mean slope at 90 m, zoom 13 (°)     |    18.7 |    25.0 |    19.2 |   19.2 |     22–35 | Montgomery & Brandon 2002; Burbank et al. 1996                   | **out** |
| Share steeper than 45°              |   6.7 % |  18.9 % |   8.9 % |  8.9 % |     0–0.1 | heuristic, no direct source                                      | in      |
| Share flatter than 5°               |  18.8 % |  17.5 % |  19.7 % | 18.8 % |    0–0.12 | heuristic, no direct source                                      | **out** |
| Valley density at zoom 14 (km⁻¹)    |    1.36 |    1.27 |    1.40 |   1.36 |     1.2–5 | Perron et al. 2009; Roering et al. 2007 (upper edge: resolution) | in      |
| Valley density, zoom 14 over zoom 9 |    4.83 |    4.39 |    5.04 |   4.83 |       ≥ 3 | follows from the density band                                    | in      |
| Zooms where density falls           |    0.00 |    0.00 |    0.00 |   0.00 |         0 | follows from the density band                                    | in      |

- bench-1: hackCoefficient 0.28, hackAnchors 11135, streams 13777/2880/625/140/21/3, valleyAnchors 30911, ridgeAnchors 14826, windows 8, floors 166, densities 0.28 / 0.60 / 1.01 / 1.14 / 1.29 / 1.36, levels 5 / 6 / 7 / 8 / 9 / 10
- bench-2: hackCoefficient 0.14, hackAnchors 12055, streams 12395/2519/548/119/20/1, valleyAnchors 27588, ridgeAnchors 12411, windows 8, floors 142, densities 0.29 / 0.63 / 1.06 / 1.19 / 1.22 / 1.27, levels 5 / 6 / 7 / 8 / 9 / 10
- bench-3: hackCoefficient 0.32, hackAnchors 9495, streams 10949/2350/526/119/24/1, valleyAnchors 24752, ridgeAnchors 11974, windows 8, floors 168, densities 0.28 / 0.59 / 1.12 / 1.20 / 1.32 / 1.40, levels 5 / 6 / 7 / 8 / 9 / 10

#### Straight belt, strike alignment 0.5

| Measure                        | Value |    Band | Source                               |         |
| ------------------------------ | ----: | ------: | ------------------------------------ | ------- |
| Half-width over outlet spacing |   NaN | 1.6–2.6 | Hovius 1996, via Talling et al. 1997 | **out** |

- 0 outlets, spacing NaN km, half-width NaN km

At strike alignment 0.5, every valley that heads near the belt's divide runs along the belt and leaves it at its east or west end, which the measure leaves out. At strike alignment 0 the belt has 32 outlets 108 km apart, a ratio of 3.0. The valleys cross the belt too rarely, not too often.

The mountain lab panel printed after these tables is unchanged from the section above.

### After tuning

`npm run calibrate` after the tuning of calibrate-relief-skeleton (its design's "As tuned" notes give each step and what was tried and dropped). What changed:

| Constant                                                 | Before    | After               | Where                        |
| -------------------------------------------------------- | --------- | ------------------- | ---------------------------- |
| Strike alignment default                                 | 0.5       | 0.2                 | `skeleton/types.ts`          |
| Depth share D (`DEPTH_SHARE`)                            | 0.95      | 0.67                | `skeleton/relief.ts`         |
| High-ground share `a` (`HIGH_SHARE`)                     | 0.4       | 0.65                | `skeleton/evaluate.ts`       |
| Flank's inner power (`FLANK_POWER`), new                 | 2         | 6                   | `skeleton/evaluate.ts`       |
| Floor half-width at 2,000 km²                            | 1 km      | 0.45 km             | `skeleton/evaluate.ts`       |
| Floor exponent (`FLOOR_EXPONENT`)                        | 0.35      | 0.22                | `skeleton/evaluate.ts`       |
| Finishing erosion's failure angle (`FAILURE_ANGLE`), new | none      | 45°                 | `skeleton/finishing.ts`      |
| Hack fit from (`HACK_POINTS`), new                       | 1,000 km² | and 25 points' area | `skeleton/geomorphometry.ts` |

Walls (9 km, exponent 0.2), the flank's exponents, `CREST_KNEE`, `STORE_POINTS`, `MAX_ANISOTROPY`, the tributaries and the fine texture keep their values.

#### region

| Measure                             | bench-1 | bench-2 | bench-3 | Median |      Band | Source                                                           |     |
| ----------------------------------- | ------: | ------: | ------: | -----: | --------: | ---------------------------------------------------------------- | --- |
| Hack exponent                       |    0.57 |    0.55 |    0.56 |   0.56 |  0.5–0.62 | Hack 1957; Rigon et al. 1996                                     | in  |
| Bifurcation ratio, median           |    4.37 |    4.79 |    4.10 |   4.37 |       3–5 | Horton 1945; Strahler 1957                                       | in  |
| Bifurcation ratio, lowest           |    3.83 |    3.80 |    3.68 |   3.80 |       ≥ 2 | Horton 1945; Strahler 1957                                       | in  |
| Bifurcation ratio, highest          |    5.28 |    6.39 |    5.17 |   5.28 |       0–7 | Horton 1945; Strahler 1957                                       | in  |
| Relief within 5 km (m)              |    1659 |    1537 |    1570 |   1570 | 1000–2000 | Montgomery & Brandon 2002                                        | in  |
| (mean - min) / (max - min)          |    0.40 |    0.39 |    0.38 |   0.39 |  0.35–0.6 | Strahler 1952; Pike & Wilson 1971                                | in  |
| Floor width exponent                |    0.35 |    0.39 |    0.41 |   0.39 | 0.25–0.45 | Clubb et al. 2022; Brocard & van der Beek 2006                   | in  |
| Floor width at 1,000 km² (km)       |    0.51 |    0.43 |    0.52 |   0.51 |   0.2–2.5 | Brocard & van der Beek 2006, via Clubb et al. 2022               | in  |
| Mean slope at 90 m, zoom 13 (°)     |    24.1 |    23.1 |    23.9 |   23.9 |     22–35 | Montgomery & Brandon 2002; Burbank et al. 1996                   | in  |
| Share steeper than 45°              |   5.1 % |   3.9 % |   4.2 % |  4.2 % |     0–0.1 | heuristic, no direct source                                      | in  |
| Share flatter than 5°               |   7.5 % |   8.4 % |   8.8 % |  8.4 % |    0–0.12 | heuristic, no direct source                                      | in  |
| Valley density at zoom 14 (km⁻¹)    |    2.19 |    1.94 |    2.27 |   2.19 |     1.2–5 | Perron et al. 2009; Roering et al. 2007 (upper edge: resolution) | in  |
| Valley density, zoom 14 over zoom 9 |    5.67 |    5.18 |    5.68 |   5.67 |       ≥ 3 | follows from the density band                                    | in  |
| Zooms where density falls           |    0.00 |    0.00 |    0.00 |   0.00 |         0 | follows from the density band                                    | in  |

- bench-1: hackCoefficient 0.96, hackAnchors 8181, streams 16549/3137/755/197/43/5/1, valleyAnchors 37061, ridgeAnchors 17869, windows 8, floors 211, densities 0.39 / 0.70 / 1.24 / 1.47 / 1.72 / 2.19, levels 5 / 6 / 7 / 8 / 9 / 10
- bench-2: hackCoefficient 1.12, hackAnchors 5271, streams 9884/1850/437/115/18/1, valleyAnchors 22085, ridgeAnchors 10421, windows 8, floors 208, densities 0.37 / 0.67 / 1.25 / 1.44 / 1.57 / 1.94, levels 5 / 6 / 7 / 8 / 9 / 10
- bench-3: hackCoefficient 0.98, hackAnchors 4382, streams 8634/1671/423/115/27/3, valleyAnchors 19224, ridgeAnchors 9370, windows 8, floors 214, densities 0.40 / 0.71 / 1.25 / 1.48 / 1.72 / 2.27, levels 5 / 6 / 7 / 8 / 9 / 10

_region: 42 s_

#### continent

| Measure                             | bench-1 | bench-2 | bench-3 | Median |      Band | Source                                                           |     |
| ----------------------------------- | ------: | ------: | ------: | -----: | --------: | ---------------------------------------------------------------- | --- |
| Hack exponent                       |    0.59 |    0.65 |    0.55 |   0.59 |  0.5–0.62 | Hack 1957; Rigon et al. 1996                                     | in  |
| Bifurcation ratio, median           |    4.56 |    4.80 |    4.93 |   4.80 |       3–5 | Horton 1945; Strahler 1957                                       | in  |
| Bifurcation ratio, lowest           |    4.15 |    4.08 |    3.99 |   4.08 |       ≥ 2 | Horton 1945; Strahler 1957                                       | in  |
| Bifurcation ratio, highest          |    7.18 |    5.25 |    6.94 |   6.94 |       0–7 | Horton 1945; Strahler 1957                                       | in  |
| Relief within 5 km (m)              |    1323 |    2283 |    1951 |   1951 | 1000–2000 | Montgomery & Brandon 2002                                        | in  |
| (mean - min) / (max - min)          |    0.43 |    0.50 |    0.43 |   0.43 |  0.35–0.6 | Strahler 1952; Pike & Wilson 1971                                | in  |
| Floor width exponent                |    0.38 |    0.53 |    0.38 |   0.38 | 0.25–0.45 | Clubb et al. 2022; Brocard & van der Beek 2006                   | in  |
| Floor width at 1,000 km² (km)       |    0.64 |    0.48 |    0.37 |   0.48 |   0.2–2.5 | Brocard & van der Beek 2006, via Clubb et al. 2022               | in  |
| Mean slope at 90 m, zoom 13 (°)     |    23.3 |    29.5 |    27.9 |   27.9 |     22–35 | Montgomery & Brandon 2002; Burbank et al. 1996                   | in  |
| Share steeper than 45°              |   2.0 % |   8.3 % |   6.6 % |  6.6 % |     0–0.1 | heuristic, no direct source                                      | in  |
| Share flatter than 5°               |   8.1 % |   4.5 % |   4.9 % |  4.9 % |    0–0.12 | heuristic, no direct source                                      | in  |
| Valley density at zoom 14 (km⁻¹)    |    1.95 |    1.86 |    2.16 |   1.95 |     1.2–5 | Perron et al. 2009; Roering et al. 2007 (upper edge: resolution) | in  |
| Valley density, zoom 14 over zoom 9 |    4.67 |    4.89 |    5.25 |   4.89 |       ≥ 3 | follows from the density band                                    | in  |
| Zooms where density falls           |    0.00 |    0.00 |    0.00 |   0.00 |         0 | follows from the density band                                    | in  |

- bench-1: hackCoefficient 0.64, hackAnchors 6231, streams 13589/2795/673/158/22/3, valleyAnchors 30623, ridgeAnchors 14530, windows 8, floors 163, densities 0.42 / 0.71 / 1.25 / 1.42 / 1.62 / 1.95, levels 5 / 6 / 7 / 8 / 9 / 10
- bench-2: hackCoefficient 0.35, hackAnchors 4664, streams 11859/2457/602/126/24/2, valleyAnchors 27146, ridgeAnchors 12481, windows 8, floors 142, densities 0.38 / 0.63 / 1.21 / 1.37 / 1.57 / 1.86, levels 5 / 6 / 7 / 8 / 9 / 10
- bench-3: hackCoefficient 0.91, hackAnchors 4988, streams 10751/2232/560/111/16/1, valleyAnchors 24633, ridgeAnchors 11520, windows 8, floors 167, densities 0.41 / 0.71 / 1.24 / 1.49 / 1.73 / 2.16, levels 5 / 6 / 7 / 8 / 9 / 10

_continent: 52 s_

#### Straight belt, strike alignment 0.2

| Measure                        | Value |    Band | Source                               |     |
| ------------------------------ | ----: | ------: | ------------------------------------ | --- |
| Half-width over outlet spacing |  1.84 | 1.6–2.6 | Hovius 1996, via Talling et al. 1997 | in  |

- 20 outlets, spacing 175.9 km, half-width 324.5 km

Every gated measure is in band.

### Durations after the tuning

Taken on 2026-12-18, with a load average of 5 to 7 from other programs (4.7 for the baseline). `npm run bench`, medians in ms over two full runs, and the planet once more alone:

| Preset    | Baseline | Run 1 | Run 2 | Planet alone | Budget |
| --------- | -------: | ----: | ----: | -----------: | -----: |
| region    |    1,323 | 1,429 | 1,321 |              |  1,000 |
| continent |    2,561 | 2,168 | 2,342 |              |  2,000 |
| planet    |    8,175 | 7,953 | 7,742 |        8,905 |  5,000 |

The planet's median over its three runs, 7,953 ms, is 2.7 % under the baseline. The region and the continent stay within the run-to-run noise of about 15 %, and both still miss their budgets as they did before the change: `tests/unit/budget.test.ts` fails for both, at 1,280 and 2,180 ms.

Tiles, from `tests/e2e/terrain3d.spec.ts` after the tuning: elevation median 0.7 ms (61 tiles), relief 243.0 ms (223), vector 69.4 ms (48), all within their budgets of 300, 300 and 120 ms.

### Other seeds

`npm run calibrate -- --no-lab --seeds calibration-2,calibration-3`, two seeds the tuning never saw. Every gated median is in band. Two single values are out: region `calibration-3` has 2,033 m of relief within 5 km (at most 2,000 m), and continent `calibration-2` a highest bifurcation ratio of 7.33 (at most 7).

#### region, other seeds

| Measure                             | calibration-2 | calibration-3 | Median |      Band | Source                                                           |     |
| ----------------------------------- | ------------: | ------------: | -----: | --------: | ---------------------------------------------------------------- | --- |
| Hack exponent                       |          0.58 |          0.56 |   0.57 |  0.5–0.62 | Hack 1957; Rigon et al. 1996                                     | in  |
| Bifurcation ratio, median           |          4.67 |          4.69 |   4.68 |       3–5 | Horton 1945; Strahler 1957                                       | in  |
| Bifurcation ratio, lowest           |          4.18 |          3.65 |   3.91 |       ≥ 2 | Horton 1945; Strahler 1957                                       | in  |
| Bifurcation ratio, highest          |          5.17 |          5.66 |   5.41 |       0–7 | Horton 1945; Strahler 1957                                       | in  |
| Relief within 5 km (m)              |          1619 |          2033 |   1826 | 1000–2000 | Montgomery & Brandon 2002                                        | in  |
| (mean - min) / (max - min)          |          0.44 |          0.45 |   0.44 |  0.35–0.6 | Strahler 1952; Pike & Wilson 1971                                | in  |
| Floor width exponent                |          0.27 |          0.43 |   0.35 | 0.25–0.45 | Clubb et al. 2022; Brocard & van der Beek 2006                   | in  |
| Floor width at 1,000 km² (km)       |          0.34 |          0.58 |   0.46 |   0.2–2.5 | Brocard & van der Beek 2006, via Clubb et al. 2022               | in  |
| Mean slope at 90 m, zoom 13 (°)     |          25.2 |          28.5 |   26.8 |     22–35 | Montgomery & Brandon 2002; Burbank et al. 1996                   | in  |
| Share steeper than 45°              |         5.3 % |         9.4 % |  7.4 % |     0–0.1 | heuristic, no direct source                                      | in  |
| Share flatter than 5°               |         6.7 % |         4.3 % |  5.5 % |    0–0.12 | heuristic, no direct source                                      | in  |
| Valley density at zoom 14 (km⁻¹)    |          2.12 |          2.18 |   2.15 |     1.2–5 | Perron et al. 2009; Roering et al. 2007 (upper edge: resolution) | in  |
| Valley density, zoom 14 over zoom 9 |          5.39 |          6.19 |   5.79 |       ≥ 3 | follows from the density band                                    | in  |
| Zooms where density falls           |          0.00 |          0.00 |   0.00 |         0 | follows from the density band                                    | in  |

- calibration-2: hackCoefficient 0.84, hackAnchors 3592, streams 6592/1275/305/68/14/1, valleyAnchors 14706, ridgeAnchors 6924, windows 8, floors 213, densities 0.39 / 0.72 / 1.29 / 1.51 / 1.74 / 2.12, levels 5 / 6 / 7 / 8 / 9 / 10
- calibration-3: hackCoefficient 1.05, hackAnchors 6469, streams 12882/2416/598/164/29/1, valleyAnchors 29085, ridgeAnchors 13872, windows 8, floors 213, densities 0.35 / 0.66 / 1.21 / 1.42 / 1.70 / 2.18, levels 5 / 6 / 7 / 8 / 9 / 10

#### continent, other seeds

| Measure                             | calibration-2 | calibration-3 | Median |      Band | Source                                                           |     |
| ----------------------------------- | ------------: | ------------: | -----: | --------: | ---------------------------------------------------------------- | --- |
| Hack exponent                       |          0.58 |          0.56 |   0.57 |  0.5–0.62 | Hack 1957; Rigon et al. 1996                                     | in  |
| Bifurcation ratio, median           |          4.84 |          4.50 |   4.67 |       3–5 | Horton 1945; Strahler 1957                                       | in  |
| Bifurcation ratio, lowest           |          3.98 |          3.94 |   3.96 |       ≥ 2 | Horton 1945; Strahler 1957                                       | in  |
| Bifurcation ratio, highest          |          7.33 |          6.00 |   6.67 |       0–7 | Horton 1945; Strahler 1957                                       | in  |
| Relief within 5 km (m)              |          1660 |          1723 |   1691 | 1000–2000 | Montgomery & Brandon 2002                                        | in  |
| (mean - min) / (max - min)          |          0.47 |          0.39 |   0.43 |  0.35–0.6 | Strahler 1952; Pike & Wilson 1971                                | in  |
| Floor width exponent                |          0.32 |          0.35 |   0.34 | 0.25–0.45 | Clubb et al. 2022; Brocard & van der Beek 2006                   | in  |
| Floor width at 1,000 km² (km)       |          0.38 |          0.35 |   0.37 |   0.2–2.5 | Brocard & van der Beek 2006, via Clubb et al. 2022               | in  |
| Mean slope at 90 m, zoom 13 (°)     |          26.3 |          23.8 |   25.1 |     22–35 | Montgomery & Brandon 2002; Burbank et al. 1996                   | in  |
| Share steeper than 45°              |         4.9 % |         4.6 % |  4.7 % |     0–0.1 | heuristic, no direct source                                      | in  |
| Share flatter than 5°               |         5.4 % |         8.2 % |  6.8 % |    0–0.12 | heuristic, no direct source                                      | in  |
| Valley density at zoom 14 (km⁻¹)    |          1.88 |          2.03 |   1.95 |     1.2–5 | Perron et al. 2009; Roering et al. 2007 (upper edge: resolution) | in  |
| Valley density, zoom 14 over zoom 9 |          4.63 |          5.60 |   5.12 |       ≥ 3 | follows from the density band                                    | in  |
| Zooms where density falls           |          0.00 |          0.00 |   0.00 |         0 | follows from the density band                                    | in  |

- calibration-2: hackCoefficient 0.70, hackAnchors 7196, streams 12288/2581/649/132/18, valleyAnchors 31771, ridgeAnchors 15239, windows 8, floors 163, densities 0.41 / 0.70 / 1.20 / 1.34 / 1.54 / 1.88, levels 5 / 6 / 7 / 8 / 9 / 10
- calibration-3: hackCoefficient 0.82, hackAnchors 5015, streams 10033/2118/537/126/21/1, valleyAnchors 22666, ridgeAnchors 10931, windows 8, floors 167, densities 0.36 / 0.65 / 1.20 / 1.36 / 1.62 / 2.03, levels 5 / 6 / 7 / 8 / 9 / 10

The straight belt does not depend on the seed list; it gives the same 1.84.

### The highest range, before and after

The same place as the baseline's screenshots (region `bench-1`, 8.550° E, 30.900° N; its stored ground now 4,043 m), taken by `node scripts/screenshots-range.mjs real/after`. Zoom 12 shows the change best: the plateau cut by a few valleys has become ridges and valleys all the way across. At zoom 14 the view now falls on a valley floor with a town at the foot of a slope.

| Zoom | Before 2D                      | After 2D                      | Before 3D                      | After 3D                      |
| ---: | ------------------------------ | ----------------------------- | ------------------------------ | ----------------------------- |
|   10 | ![](real/before/zoom10-2d.png) | ![](real/after/zoom10-2d.png) | ![](real/before/zoom10-3d.png) | ![](real/after/zoom10-3d.png) |
|   12 | ![](real/before/zoom12-2d.png) | ![](real/after/zoom12-2d.png) | ![](real/before/zoom12-3d.png) | ![](real/after/zoom12-3d.png) |
|   14 | ![](real/before/zoom14-2d.png) | ![](real/after/zoom14-2d.png) | ![](real/before/zoom14-3d.png) | ![](real/after/zoom14-3d.png) |

## The mountain lab

Task 5.3 of the `relief-skeleton` change compared the skeleton's relief with the mountain lab and set its first constants. It is kept as a reference: the tuning against real ranges above has since changed most of these constants, and `npm run calibrate` still prints the lab panel unless given `--no-lab`.

![The lab, the lab before its erosion passes, and the world](calibration.png)

From left to right:

- the lab's default range (`docs/mountain-lab/example-relief.png`, re-rendered by the port);
- the same range before its nine erosion passes;
- a crop of the world `bench-1` (region), with the constants below.

All three panels are drawn with the lab's own shading. The image before calibration is [calibration-before.png](calibration-before.png).

### How to reproduce

```bash
npx vite-node --config scripts/vite.bench.config.ts scripts/calibrate-relief.ts
```

The script writes `calibration.png` and prints the measures below. Its optional arguments are:

- an output path, a seed, a size preset and a centre;
- `CAL_PARAMS` (JSON), which overrides the skeleton's parameters;
- `OVERLAY=1`, which also draws the stored valleys (blue) and ridges (red) over the world.

### Method

- **What is drawn.** The world panel is the skeleton's elevation function `E` at full resolution, not a screenshot of the map at zoom 10.
  - A region's stored grid has cells of about 22 km, so a 50 km crop of the map holds 2 × 2 cells.
  - Until task 7.1 blends `E` into the detail sampler, zoom 10 draws those cells under the old detail noise, and shows nothing of the skeleton.
  - `E` is what close zoom will draw once 7.1 lands. It comes before the level-of-detail tributaries (7.2) and the finishing erosion (7.3).
- **Crop size.** The crop is the lab's own square, 47 km (`LAB_KM`), so both panels are at the same scale. That is close to the 50 km the task asks for.
- **Where.** Crops are centred on stored valley anchors that drain 1,000–4,000 km², about as much as the lab's trunk (about 2,000 km²).
  - The highest such anchor is drawn.
  - The measures are averaged over the eight highest crops that lie at least one crop apart.
- **Vertical stretch.** The lab's heights are in units of the square's side, so read as metres it is far steeper than real mountains: a 12 km spread over 47 km, with a mean slope of 62°.
  - Each world crop is stretched so that its relief, from the 5th to the 95th percentile, equals the lab's.
  - The stretch, about 5×, is reported.
  - Slopes are measured as drawn, after the stretch.
- **Valley spacing.** Rows and columns are scanned for minima that lie below the ground on both sides by a share of the relief. The ground is smoothed first, so the lab's gullies do not count.
  - All valleys: smoothed over 1 km, at least 5 % of the relief deep.
  - Main valleys: smoothed over 3 km, at least 25 % deep.
  - The spacing is the length scanned divided by the minima found.
  - Main-valley spacing above the crop size means fewer than one per row or column. It only compares like with like.
- **Comparing like with like.** The lab's gullies come from its erosion passes, which the world gets in task 7.3. The fair comparison for the skeleton's structure is the lab before those passes. The eroded lab is the final look to aim for.

### Measures

`bench-1`, region, eight crops:

| Measure                               |   Lab | Lab before erosion | World before | World after |
| ------------------------------------- | ----: | -----------------: | -----------: | ----------: |
| Relief, 5th to 95th percentile (m)    | 12445 |              12875 |         2740 |        2546 |
| Vertical stretch                      |     1 |                  1 |         4.72 |        5.06 |
| Mean slope as drawn (°)               |  62.4 |               47.9 |         52.6 |        53.3 |
| Steeper than 30° as drawn             |  87 % |               80 % |         82 % |        83 % |
| Flatter than 5° as drawn              |   1 % |                1 % |          6 % |         2 % |
| High ground flatter than 15° as drawn |   1 % |                2 % |          5 % |         2 % |
| Main valley spacing (km)              |  57.1 |               56.0 |         41.9 |        42.2 |
| Valley spacing (km)                   |  18.8 |               22.3 |         16.2 |        16.5 |

A second world, `calibration-2`, gives a valley spacing of 15.7 km and flat ground of 1 %, with the high ground flat on 3 %.

The skeleton's valleys lie about 12 % closer than the eroded lab's, and its slopes and flat ground now match. The hierarchy reads as in the lab:

- broad trunk floors;
- side valleys whose floors narrow towards their heads;
- walls that meet at the interfluves instead of leaving flat ground between them.

### Constants

| Constant                                       |        Before |     After | Where                                     |
| ---------------------------------------------- | ------------: | --------: | ----------------------------------------- |
| Valley floor exponent (`FLOOR_EXPONENT`)       |           0.5 |      0.35 | `skeleton/evaluate.ts`                    |
| Valley wall exponent (`WALL_EXPONENT`)         |           0.3 |       0.2 | `skeleton/evaluate.ts`                    |
| Floor half-width and wall at 2,000 km²         |    1 km, 9 km | unchanged | `skeleton/evaluate.ts`                    |
| High-ground share `a` (`HIGH_SHARE`)           |          0.55 |       0.4 | `skeleton/evaluate.ts`                    |
| Crest knee (`CREST_KNEE`), new                 | hard cap at 1 |       0.8 | `skeleton/evaluate.ts`                    |
| `A_store` (`STORE_POINTS` × finest point area) |             1 | unchanged | `skeleton/generate.ts`                    |
| Depth share D (`DEPTH_SHARE`)                  |          0.95 | unchanged | `skeleton/relief.ts`                      |
| Strike alignment default, most anisotropy      |        0.5, 3 | unchanged | `skeleton/types.ts`, `skeleton/solver.ts` |

#### Floor and wall widths

The lab's side valleys narrow more slowly than the square-root rule. For its default seed:

- the three long ones keep 0.46–0.80 of the trunk's floor and 0.64–0.81 of its walls;
- the two short ones keep 0.26–0.29 of the floor and about 0.40 of the walls.

Their lengths suggest they drain a tenth to a hundredth of the trunk's area. Fitted to those ratios, the floor exponent is about 0.3–0.35 and the wall exponent about 0.15–0.25.

With the old exponents the smallest stored valleys had 2.4 km walls. Their neighbours' walls did not meet, which left flat high ground between them. A valley draining 20 km² now has a 0.2 km floor half-width and 3.6 km walls, against 1 km and 9 km for the trunk.

#### High ground and crest cap

In the lab, the ground far from any ridge stands at about 0.4 of a crest's height above the trunk's mouth (0.113 plus its tilt, against a crest of 0.303). The design's guess of 0.55 put the far ground too high, close to the crests.

The high ground was also capped hard at the crest. Where the crest noise and the texture added up past it, this left flat tops with sharp edges, the grey patches in `calibration-before.png`. The share now eases towards the crest above 0.8 (`belowCrest`), so it never exceeds the crest and leaves no flat top.

#### What was tried and kept

- **`A_store`.** Storing only valleys that drain at least 2 finest points' areas gives a spacing of 18.5 km, the eroded lab's 18.8 km. It also stores fewer anchors.
  - It breaks the spec scenario "A region resolves alpine valleys": the median distance between first-order valleys becomes 9.1 km, against at most 8 km.
  - The threshold therefore stays at 1. The level-of-detail tributaries (7.2) add the finer valleys at close zoom either way.
- **Depth share D.** Trunks (1,000 km² or more) sit a median 0.86 of the way down from target to base, the middle half at 0.84–0.89. Side valleys sit at 0.79–0.83.
  - In the lab the trunk sits 0.92–0.98 of the way down. The design's 0.5–0.7 was too shallow, and 0.95 already brings the world close.
  - Deeper beds would also starve the glaciers, which feed on the ground halfway between bed and target.
- **Strike alignment.** At 0, 0.25, 0.5 and 1, with the starting constants:
  - valley spacing stayed between 15.4 and 16.7 km;
  - main-valley spacing stayed between 42 and 48 km.

  At 1 some crops show a single trunk along the belt with tributaries across it, much like the lab. Others show several parallel trunks. The default stays at 0.5, where the spec checks that tributaries cut across the belt.

### What still differs

- **Gullies.** The lab's dense gullies come from its erosion passes. The world gets them from the finishing erosion at close zoom, which now lets ground fail at 45°.
- **Finer tributaries.** The lab's shortest side valleys are about as fine as the stored spacing. The world grows finer generations at close zoom, down to 0.4 km apart.
- **Fuller walls.** After the tuning, the walls fill out sooner from the floor than the lab's square profile (`FLANK_POWER` 6), and the high ground keeps 0.65 of a crest's relief, not the lab's 0.4. Real ranges' hypsometry and slopes ask for both; glaciated valleys keep the lab's square.
- **Absolute relief.** It is not compared: the lab's heights have no unit. Relief is now measured against real ranges instead (1,000–2,000 m within 5 km).
