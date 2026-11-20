# Design

## Context

See proposal.md for the motivation.

**How mountain relief is built today** (`fineNoise` in `src/lib/world/detail/detail.ts`):

- Octave `k` samples isotropic simplex noise at frequency `2^k / cell` through `createSurfaceNoise`:
  - 2D in lon/lat on a region;
  - 3D on a sphere of radius 180/π on a planet.
- It leans towards a ridge, and is weighted by the plain and mountain spectra blended by the mountain field `m`.
- In mountains, finer octaves are scaled down in the coarser ones' hollows (`HOLLOW_DETAIL`).
- The sum is multiplied by the amplitude field: in mountains, 0.55 × prominence.
- River valleys and glacial troughs are then carved along stored river lines (`valleys.ts`).

**Scale.** A stored cell is about 26 km. Octave `k` has a wavelength of 26 km / 2^k: 6.5 km for k = 2, 1.6 km for k = 4, 400 m for k = 6. Each zoom level adds one octave, and the levels are:

| Zoom | 5 | 7 | 9 | 11 | 13 |
| --- | --- | --- | --- | --- | --- |
| Level | 1 | 3 | 5 | 7 | 9 |

**Why downslope-relief made combs.** It stretched every broad octave along the same stored slope. All the features on a flank then ran parallel to each other, at the same angle, whatever their size.

**What "erosion noise" does instead** (the terrain-shader family, Clay John's eroded noise and Rune Skovbo Johansen's phacelle noise):

- Each octave is a set of stripes oriented by the slope of the surface built so far.
- A fine octave sitting on the flank of a coarse ridge follows that ridge's side, not the main slope.
- Directions therefore change from one octave to the next, which is what makes branching.
- It is still a pure function of position, so it is tileable.

**Current costs.** The relief tile median over the highest range was 39.7 ms when mountain-relief was measured. The budget is a 50 ms median per tile kind.

## Goals / Non-Goals

**Goals:**

- Gullies that run downslope and branch, on mountains, from zoom 7 to 13.
- Calm relief in the stored valleys, so the eroded network reads.
- All existing zoom-detail scenarios still pass, and plains are bit-identical.
- No seams or creases, identical on every tile and thread, on regions and planets.
- Tiles within a 50 ms median.

**Non-Goals:**

- A drainage-consistent fine network: gullies may still end in closed hollows.
- Deposition, fans or meanders.
- Changing the stored world or the 3D exaggeration.

## Decisions

### 1. Gradients come with the noise

The direction of each gully octave needs the gradient of everything coarser at the sample point. Finite differences would triple the noise evaluations, so gradients are computed analytically.

- **`noise.ts`:** variants of the 2D and 3D simplex that also write their gradient. The value is bit-identical to today's functions, which stay as they are for every other caller.
- **`surfaceNoise.ts`:** `rawEachWithGradient(x, y, frequencies, values, gradX, gradY)`, giving gradients in noise units per metre east and north.
  - Region: ∂/∂lon and ∂/∂lat, divided by 111 195·cos(lat) and 111 195.
  - Planet: the 3D gradient projected onto the local east and north unit vectors at the sample point.
- **`bicubic.ts`:** `sampleBicubicGradient`, the stored height's gradient in metres per metre, by differentiating the same kernel.
- **Approximations accepted:**
  - the amplitude field's gradient is ignored, since it varies at the stored scale;
  - the hollow scaling's derivative is ignored.

  Both only bend the direction slightly and keep it smooth.

### 2. The surface beneath, and the gully kernel

**The surface beneath.** For octave `k`, `H_k` is the stored height plus the amplitude times the weighted octaves before `k`. Its gradient `g_k`, in metres per metre, comes from decision 1 and from each gully octave's own derivative.

- **Direction:** `c_k = g_k⊥ / |g_k|`, the across-slope unit vector in the local east/north frame.
- **Strength:** `s_k = m · smoothstep(SLOPE_FROM, SLOPE_TO, |g_k|)`. It is exactly 0 below `SLOPE_FROM` > 0. Near-flat ground, where the direction is unstable, therefore gets no gully at all, and the value stays C1.

**The gully kernel**, phacelle-style:

- **Lattice.** Stripes of wavelength `λ_k` (the octave's wavelength) on a lattice of the same spacing, with a hashed phase at each lattice point.
  - Region: a 2D lattice in a locally isometric frame (longitude × cos of the middle latitude), using the 4 corners of the cell holding the point.
  - Planet: a 3D lattice on the sphere, using the 8 corners of the cube cell. The direction is the 3D tangent vector, so there is no seam and no pole distortion.
- **Each corner `i`** contributes `cos(2π·(⟨P − Q_i, c_k⟩ / λ_k + φ_i))`, weighted by a quintic tensor weight `w_i`.
  - Every corner uses the same direction, the one at the sample point. The stripes are therefore parallel locally, and only their phases blend, which breaks them into gullies of finite length.
- **Value:** `G_k = Σ w_i·cos_i / √(Σ w_i²)`, which restores the variance, followed by a soft limit to ±1 (identity below 0.8).
- **Derivative** for the next octave: `−Σ w_i·sin_i·(2π/λ_k)·c_k / √(Σ w_i²)`. Like Clay John's version, it ignores the weights' and direction's own derivatives.
- **Profile.** `G_k` goes through the existing ridge transform, so crests are sharp and furrows rounded. Its lean is tuned in apply.

**In the octave sum.** For octaves in the gully band (`GULLY_FROM` ≥ wavelength ≥ `GULLY_TO`, starting at about 8 km and 200 m), `n_k = n_iso,k + s_k·(G_k − n_iso,k)`.

- Weights, hollow scaling and the spectrum are unchanged, so the amplitude bound holds.
- Coarser octaves stay isotropic. They are few, broad, and calmed in stored valleys.
- Finer octaves stay isotropic texture.

**Alternatives considered:**

- _Clay John's 3×3 jittered Gaussian kernel:_ nicer gullies, but 9 exponentials per octave on a region and 27 on a planet. It is the fallback if phacelle stripes read too regular.
- _Orienting by the stored slope only:_ this is downslope-relief, and it makes combs.
- _Gabor noise:_ far over budget.

### 3. The stored-valley field

The stored-valley field is computed on the stored grid next to the mountain field in `reliefFields`, and sampled by B-spline.

- **Position index.** `p = h − mean(h within 2 cells)` measures how far a cell lies below or above its surroundings.
- **Valleyness.** `v = smoothstep(0, VALLEY_DEPTH, −p / max(prominence, 300 m))`: 0 on ridges and slopes, 1 in clear stored valleys.
- **Effect.** The mountain amplitude is multiplied by `1 − m·v·(1 − VALLEY_CALM)`. `VALLEY_CALM` is about 0.35, tuned to pass "Stored valleys are calm".
- **Plains** have `m = 0`, so they are untouched.

This follows the whole eroded network, including valleys without a stored river line, because stored erosion and glaciers put a low cell between higher ones wherever they cut.

### 4. Stored rivers and troughs

`valleys.ts` is unchanged: it still carves along stored rivers and calms its own floors. Gullies are added before carving, as the fine relief is today, so a valley floor stays calm through `VALLEY_FLOOR_RELIEF`.

### 5. Cost and mitigations

Extra work happens only on mountain samples with `s_k > 0`:

- the simplex gradients, about 1.3× each octave;
- 4 cosines per gully octave on a region, 8 on a planet;
- one bicubic gradient.

The estimate is +20 to 35 % on relief and DEM tiles over the highest range. If that goes over the 50 ms median, in order:

- skip the kernel when `s_k = 0`;
- narrow the band to octaves 2 to 5;
- replace `cos`/`sin` with a short polynomial;
- on a planet, use the tangent-plane projection of a 2D lattice per face of a cube map.

### 6. Tests

**Unit tests (zoomDetail):**

- **Gradients:**
  - simplex 2D and 3D gradients match finite differences;
  - surface-noise gradients match finite differences in metres, on a region and across the antimeridian of a planet;
  - the bicubic gradient matches finite differences.
- **Gullies run downslope.** On flank points of the highest range (stored slope ≥ 3 %, `m > 0.9`), the directional variation of the relief the gully band adds at level 7 is compared across and along `g` at the band's first octave. The ratio must be at least 1.5. This reuses downslope-relief's directional measure, from the stash.
- **Gullies branch.** On the same points, the angle between `g` at the finest gully octave and the stored downslope must exceed 30° in at least 25 % of places.
- **Stored valleys are calm.** At level 5, on mountain cells away from rivers, the RMS of the added relief in the bottom quarter of `p` must be at most half that in the top quarter.
- **No crease.** Second differences shrink as the step squared on flanks, on summits, and across stored crest and valley lines.
- **Plains are unchanged:** samples with `m = 0` are bit-identical to before. This is checked against values recorded from today's code.
- **Existing scenarios:** mountain slopes, plains slopes, finer levels, fade-in, valleys, troughs, the amplitude bound and determinism all pass.

**E2E:**

- the tile budget test;
- before and after screenshots at zooms 7, 9 and 11, in 2D and 3D, region and planet;
- the whole suite.

### 7. Withdrawing downslope-relief

The stash entry `downslope-relief WIP` (`25e2c81`) is read with `git stash show -p` to copy its directional measure into the tests. The following are not done without the user's yes:

- removing `openspec/changes/downslope-relief/`;
- dropping the stash entry.

The stash is shared with other worktrees.

## Risks / Trade-offs

- **[Phacelle stripes read as regular corrugation on long, even flanks]** → Mitigation: hashed phases, the chained direction, and the soft ridge profile. Fallback: the jittered Gaussian kernel (decision 2).
- **[Branching measure passes while the picture still looks combed]** → Mitigation: judge by eye on the before/after boards at zooms 7, 9 and 11, with the user, before concluding.
- **[Valleyness calms relief on genuine but narrow stored ridges between two valleys]** → Accepted. Ridges are cells above their surroundings, so `v = 0` there. Only the cells between valleys are calmed.
- **[Analytic gradients drift from the value if the noise code changes]** → Mitigation: finite-difference tests on all three gradients.
- **[Budget]** → Mitigations in decision 5, measured in the e2e budget test.

## Migration Plan

No data migration: saved worlds are unchanged, and detail is recomputed when viewed. Rollback is reverting the change. Plains and level 0 are untouched.

## Open Questions

- `GULLY_FROM`, `GULLY_TO`, `SLOPE_FROM`/`SLOPE_TO`, the ridge lean of gullies, `VALLEY_DEPTH` and `VALLEY_CALM` are tuned in apply. None of them changes the specs.
