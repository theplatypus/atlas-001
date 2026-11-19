# Design

## Context

See proposal.md for the motivation.

**How mountain relief is built since mountain-relief** (`fineNoise` in `src/lib/world/detail/detail.ts`):

- each octave `k` samples isotropic noise `n_k = reliefNoise.raw(x, y, 2^k / cell)`;
- it leans towards a ridge (`ridge(n) = 1` where `n = 0`, so crests follow the zero lines of `n`);
- it is weighted by the plain and mountain spectra blended by the mountain field `m`;
- finer octaves are scaled down in the coarser ones' hollows.

The ridge transform makes a crest of every zero line of `n` and a hollow of every extremum. With isotropic `n`, the zero lines form an even net and the extrema form closed bowls: this is the "even bumps" look from afar.

**Noise.** `createSurfaceNoise` samples 2D simplex noise on lon/lat for a bounded region. For a planet it samples 3D noise on a sphere of radius 180/π, so one unit of arc is one degree. Any oriented sampling must work in both.

**Scale.** The stored height cell is about 26 km at the presets, so octaves 0 to 3 have wavelengths of 26, 13, 6.5 and 3.3 km.

## Goals / Non-Goals

**Goals:**

- Broad mountain octaves elongated downslope. Spec measure: at least 1.8 times more variation across the downslope direction than along it, on a range's flanks at zoom 9.
- No change on plains, on flat stored ground, or in the amount of relief, so all mountain-relief measures still hold.
- No seams or creases. Identical on every tile and thread, on regions and planets.
- Relief tiles still within a 50 ms median.

**Non-Goals:**

- Drainage: hollows may still be closed, just elongated.
- Valleys that deepen downstream.
- Changing the stored world.

## Decisions

### 1. The orientation field: doubled-angle slope vectors on the stored grid

The orientation is precomputed once per world on the stored grid, like the mountain field, and sampled by uniform B-spline.

- **Gradient per cell.** `(g_x, g_y)` is the central difference of stored height, in metres per metre, with longitude distances scaled by `cos(latitude)`. Columns wrap on a planet.
- **Orientation vector.** `o = (g_x² − g_y², 2·g_x·g_y) / |g|`. Its length is the slope `|g|` and its angle is twice the downslope angle `θ`.
- **At a point.** `θ = ½·atan2(o_y, o_x)` and `strength = |o|`.

Doubling the angle makes a direction and its opposite the same vector. On the two sides of a stored crest line, the slopes point opposite ways but give the same `o`, so the orientation is continuous across crests and valley floors. At a summit or in a basin, vectors from all directions cancel and `strength` falls to zero there. That is exactly where the orientation is undefined, and it fades out with it.

- **Anisotropy.** `a = m · smoothstep(0.01, 0.05, strength)`, between stored slopes of 1 % and 5 %. Plains (`m = 0`) and flat stored ground get `a = 0`.

**Alternative considered:** the raw gradient angle. It flips by 180° across every crest and valley line, and is undefined at summits, with a visible seam at both.

### 2. Oriented noise from a fixed set of stretches, blended by orientation

The sampling frame is not rotated per point. Rotating it by a varying angle `θ(x, y)` stretches and shears features in proportion to the distance from the rotation's origin, which shows as swirls far from it. The design instead uses a few fixed linear stretches, each one global and so undistorted, and blends them.

- **Regions (plane):**
  - three directions `d_i` at 0°, 60° and 120°, in a locally isometric frame (longitude scaled by the cosine of the world's middle latitude);
  - stretch `i` samples the 2D noise at `M_i · p`, where `M_i` compresses distances along `d_i` by `1 / S_k`, so features are `S_k` times longer along `d_i`;
  - weights `w_i = cos²(1.5·Δ_i)` for `|Δ_i| < 60°` and 0 otherwise, where `Δ_i` is the angle between `θ` and `d_i` (modulo 180°);
  - at most two weights are non-zero, they always sum to 1, and they are smooth (zero derivative at both ends), so the blend has no crease where it hands over between directions.
- **Planets (sphere):**
  - six fixed compression axes `a_i`, the vertex axes of an icosahedron, each compressing the 3D sample point along `a_i` by `1 / S_k`;
  - at a point `P`, the axis' projection onto the tangent plane gives its local direction and its effectiveness `e_i = |proj(a_i)|`. An axis nearly normal to the surface does not orient anything there;
  - weights use the same angular kernel times `e_i²`, normalised to sum to 1. Only axes with a weight above 0.02 are evaluated (two or three in practice).
- **Blend.**
  - The oriented sample is `n_or = Σ w_i·n_i / √(Σ w_i²)`, which restores the variance that averaging takes away.
  - It is softly limited to ±1 (identity below 0.8, a smooth knee above), so the octave stays within −1 to 1 and the relief within its amplitude.
  - The octave's noise becomes `n = n_iso + a·(n_or − n_iso)`, where `n_iso` is today's sample. With `a = 0` it is today's value exactly.
- **Then as before.** The ridge transform, weights and multifractal scaling apply unchanged. Because `n`'s zero lines now run along `θ`, the crests (spurs) and the hollows between them run downslope.

**Alternatives considered:**

- _Per-point rotation:_ distortion, as above.
- _Gabor or phasor noise_ with a local orientation: principled, but about ten kernels per octave per sample, far over budget.
- _Domain warping towards downslope:_ tried during mountain-relief; it gave marble swirls.
- _Erosion or flow simulation:_ not a per-point function, so not tileable.

### 3. Which octaves, and how much

- The stretch falls with the octave: `S_k = 1 + (S_0 − 1)·0.6^k`, with `S_0` = 3.
- Octaves whose wavelength is under 3 km are not oriented. They skip the oriented samples entirely and stay isotropic, which is what lets small valleys meet the large ones at an angle (branching).
- `S_0`, the 0.6 decay and the 3 km cutoff are tuned in apply against the spec measure and by eye.

### 4. Noises for the stretches

- Each direction gets its own seeded noise (`${seed}::height::relief::downslope::i`), so the blended directions are independent.
- The isotropic `n_iso` remains the existing relief noise, which is what keeps `a = 0` identical to today.

### 5. Cost

On mountain samples with `a > 0`, the oriented octaves (three or four) cost two or three extra noise evaluations each, plus two B-spline samples for the orientation field. All other samples are unchanged. The estimate is +25 to 40 % on mountain relief tiles, against today's 39.7 ms median over the highest range. If that goes over 50 ms:

- orient only the three broadest octaves;
- skip `n_iso` where `a = 1`.

### 6. Tests

**Unit tests (zoomDetail):**

- **Orientation:**
  - on flank points (stored slope ≥ 3 %, `m > 0.9`), the relief added at zoom 9's level over level 0, with no rivers, varies at least 1.8 times as much across `θ` as along it (mean absolute directional differences);
  - on summits or plateaus with `strength` < 0.5 %, the ratio is between 0.8 and 1.25.
- **Plains:** the existing exact-plains test passes unchanged.
- **No crease:** second differences across stored crest and valley lines, found where `o` is continuous but `g` flips, shrink as the step squared.
- **Mountain-relief tests:** slopes, relief, the bound `|added| ≤ A`, fade-in, the finer-levels test and valleys all pass.
- **Orientation field:** continuous across a synthetic ridge; zero strength at a synthetic cone's summit.

**E2E:**

- the tile budget test;
- before and after screenshots at zooms 7.5 and 11.5 in 2D and 3D;
- the whole suite.

## Risks / Trade-offs

- **[Elongation too strong makes parallel grooves (corduroy) on long even slopes]** → Mitigation: `S_0` is moderate, finer octaves are stretched less and finer than 3 km not at all, and the multifractal scaling stays. Tune by eye.
- **[Blending two directions 60° apart shows cross-hatching where the weights are equal]** → Mitigation: the cos² kernel keeps the blend short, and the variance is restored. If hatching shows, use four directions at 45° (one more evaluation).
- **[The orientation follows the stored 26 km field, so it is coarse: spurs fan out from the massif as a whole, not from each stored-scale peak]** → Accepted: that is the scale it fixes. Finer structure stays isotropic.
- **[Planets: axes nearly normal to the surface leave places where only one direction is effective]** → Mitigation: six axes leave at least two effective directions everywhere on the sphere. The weights already scale with effectiveness.
- **[The soft limit to ±1 slightly flattens the strongest oriented crests]** → Accepted: it only acts above 0.8, and it keeps the amplitude bound the spec requires.
- **[Budget]** → Mitigations in decision 5. Measured in the e2e budget test.

## Migration Plan

Archive mountain-relief (and add-3d-terrain) before applying this change, so the main `zoom-detail` spec holds the requirement this delta modifies. No data migration: saved worlds are unchanged, and the detail is recomputed when viewed.

## Open Questions

- The exact `S_0`, its decay and the 3 km cutoff are tuned in apply. None of them changes the specs or the tasks.
