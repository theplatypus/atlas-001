# Relief skeleton: calibration against the mountain lab

This records task 5.3 of the `relief-skeleton` change: how the skeleton's relief was compared with the mountain lab, and which constants came out of it.

![The lab, the lab before its erosion passes, and the world](calibration.png)

From left to right:

- the lab's default range (`docs/mountain-lab/example-relief.png`, re-rendered by the port);
- the same range before its nine erosion passes;
- a crop of the world `bench-1` (region), with the constants below.

All three panels are drawn with the lab's own shading. The image before calibration is [calibration-before.png](calibration-before.png).

## How to reproduce

```bash
npx vite-node --config scripts/vite.bench.config.ts scripts/calibrate-relief.ts
```

The script writes `calibration.png` and prints the measures below. Its optional arguments are:

- an output path, a seed, a size preset and a centre;
- `CAL_PARAMS` (JSON), which overrides the skeleton's parameters;
- `OVERLAY=1`, which also draws the stored valleys (blue) and ridges (red) over the world.

## Method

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

## Measures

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

## Constants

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

### Floor and wall widths

The lab's side valleys narrow more slowly than the square-root rule. For its default seed:

- the three long ones keep 0.46–0.80 of the trunk's floor and 0.64–0.81 of its walls;
- the two short ones keep 0.26–0.29 of the floor and about 0.40 of the walls.

Their lengths suggest they drain a tenth to a hundredth of the trunk's area. Fitted to those ratios, the floor exponent is about 0.3–0.35 and the wall exponent about 0.15–0.25.

With the old exponents the smallest stored valleys had 2.4 km walls. Their neighbours' walls did not meet, which left flat high ground between them. A valley draining 20 km² now has a 0.2 km floor half-width and 3.6 km walls, against 1 km and 9 km for the trunk.

### High ground and crest cap

In the lab, the ground far from any ridge stands at about 0.4 of a crest's height above the trunk's mouth (0.113 plus its tilt, against a crest of 0.303). The design's guess of 0.55 put the far ground too high, close to the crests.

The high ground was also capped hard at the crest. Where the crest noise and the texture added up past it, this left flat tops with sharp edges, the grey patches in `calibration-before.png`. The share now eases towards the crest above 0.8 (`belowCrest`), so it never exceeds the crest and leaves no flat top.

### What was tried and kept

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

## What still differs

- **Gullies.** The lab's dense gullies come from its erosion passes. The world gets them from the finishing erosion at close zoom (7.3).
- **Finer tributaries.** The lab's shortest side valleys are about as fine as the skeleton's spacing. Finer ones come from the level-of-detail tributaries (7.2).
- **The map at zoom 10.** Today it still draws the stored grid under the old detail noise. The calibrated relief appears there with 7.1.
- **Absolute relief.** It is not compared: the lab's heights have no unit. A region's crops span about 2.5 km from the 5th to the 95th percentile, under crests of 4.5–4.8 km.
