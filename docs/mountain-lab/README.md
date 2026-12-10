# Mountain-lab reference

`mountain-lab.html` is a standalone browser experiment that generates one heightmap for a whole mountain range. Two ridge curves set the high ground, and a connected tree of valley curves sets the low ground. Each valley has a longitudinal profile, a floor, two independently shaped walls and an inner channel. Nine drainage-and-erosion passes then cut finer features. `example-relief.png` is its output for the defaults.

It is the visual target of the `relief-skeleton` change. The HTML is the canonical reference: where its written specification and its code differ, the code wins. `src/lib/world/skeleton/lab/` is an exact TypeScript port of it, checked by `tests/unit/mountainLab.test.ts`, and the dev page `/lab` renders that port.

## Contract

`generate(seed, connectedControlCurves, branchCount, variation) → heightmap`

| Input or output | Value                                                                                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seed`          | Unsigned 32-bit integer. Default 4317.                                                                                                                                            |
| Curves          | Ordered 2D anchors in the unit square, `x` rightwards and `y` downwards. Indices 0–5 are valleys (0 the trunk), each ordered from its mouth upstream. Indices 6 and 7 are ridges. |
| `branchCount`   | 0–5, the number of side valleys used. Default 5.                                                                                                                                  |
| `variation`     | 0–1. Default 0.75.                                                                                                                                                                |
| Heightmap       | 360 × 360 Float64, row-major, sample `(col / 359, row / 359)`. All four edges are outlets.                                                                                        |

Junctions `[parent, anchor]` for valleys 1–5: `[0,1]`, `[0,2]`, `[0,3]`, `[1,1]`, `[2,1]`. `connect` sets each tributary's first point to its parent anchor, so the defaults' own first points for valleys 1 and 2 (`[.22,.64]`, `[.47,.56]`) are never used.

## Verification

For seed 4317, five side valleys and variation 0.75, after pass 9 and before display smoothing:

| Column | Row |            Elevation |
| -----: | --: | -------------------: |
|      0 |   0 |  0.13239075719074556 |
|    180 | 180 |  0.07212902044637733 |
|     80 | 226 | 0.022634762993214288 |
|    359 | 359 |   0.1697813061044994 |

To hash it, encode each `Math.round(height × 1e6)` in row-major order as a signed 32-bit little-endian integer. Its SHA-256 is:

```text
9a96394209aead614d68b985a30fd3d0faec4cdfd59804d33800191b962a9aeb
```

## Details a port must keep

- **Noise.** 2D value noise with the hash `seed ^ imul(i, 374761393) ^ imul(j, 668265263)`, eased with `t²(3 − 2t)`. Seeds are combined as numbers, `seed + 906`, and then truncated to 32 bits by `^`.
- **Curves.** Uniform Catmull–Rom with 64 samples per span, plus the last anchor. Each interior sample is displaced along the normal by `strength · sin²(πt) · min(.23, span) · bend / |tangent|`. The bend is measured against arc length along the _undisplaced_ spline.
- **Spatial bins.** Valley samples go into 16 × 16 bins within a radius of `1.22 · width + 1.25 · wall`. A cell keeps the nearest sample per valley; a strictly smaller distance wins.
- **Ridges.** Distance to a ridge is measured to the nearest ridge _sample_, starting from a minimum of `.27²`.
- **Routing jitter.** Two Float32 jitters per cell, `x` then `y`, from an LCG seeded with `seed >>> 0`. Neighbour distances are Float32 and computed only for indices `N+1 … count−N−2`.
- **Priority flood.** A binary heap ordered by `(level, index)`. Neighbours are visited in the order NW, N, NE, W, E, SW, S, SE, and wrapping across columns is rejected.
- **Receivers.** The steepest strictly positive slope wins, in neighbour order. A cell with no such slope keeps the flood's receiver.
- **Erosion step.** `h = (max(h, h_r) + uplift + rate · h_r) / (1 + rate)`, where `rate = .26 · √area / length`. It is applied downstream first, using the receiver's updated height. Fixed cells are the valley floors (`blend = 0`) and the border.
- **Shading.** One 1-2-1 smoothing of the interior, then central differences scaled by `N / 2`, with light `(.29·dx + .63·dy + .72) / √(dx² + dy² + 1)` and grey `clamp(143 + 135·light, 28, 252)`.
