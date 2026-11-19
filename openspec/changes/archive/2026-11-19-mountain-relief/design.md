# Design

## Context

See proposal.md for the motivation and the measurements.

**How detailed elevation is built today** (`src/lib/world/detail/detail.ts`):

- the stored height, sampled by Catmull-Rom;
- plus `amplitude × fineNoise(level)`, where:
  - `amplitude` is a B-spline-sampled field of `0.25 · range3×3 + 20` per stored cell;
  - `fineNoise` sums one octave per level, at frequency `2^k / heightCell` with weight `0.5 · 0.42^k`, blending towards rounded ridges by a mountain weight `clamp((amplitude − 120) / 400)`;
- valleys carve along stored rivers by `amplitude · min(1.5, 0.6 + 0.15·order)`, capped at 70 % of the ground;
- the coast clamps the result.

**Scale.** The stored height cell is about 26 km (0.234°) at the Region, Continent and Planet presets. A custom world can be finer.

**Colour and shading** (`colourRelief` in `reliefTile.ts`):

- colour is `sampleRamp(ELEVATION_RAMP, e)`, which turns grey from 3,200 m and white from 4,400 m;
- shading is `shadeRelief(dzdx, dzdy, zoom)`, with `reliefExaggeration(z) = clamp(5·2^((11−z)/3), 5, 60)`.

**Climate.** The climate stage stores `temperatureSummer`, the warmest month at the stored surface, already lapse-corrected for stored elevation. Its lapse rate parameter defaults to 6.5 °C/km. Detail does not read climate today.

**Tile signature.** `tileSignature.ts` hashes the outputs of `regions`, `landMask`, `plates`, `height`, `rivers` and `biomes`, plus the lakes graph.

## Goals / Non-Goals

**Goals:**

- Real mountain slopes (spec: median at least 20 % and at least 800 m of relief in a 16 km square at zoom 11 over the highest range) without touching plains, level 0 or the stored world.
- Relief whose character is eroded: sharp crests, smoother floors, rough high ground. Not uniform fBm, which the user found "too regular".
- Snow placed by the world's climate.
- Tiles at the same cost as now (median at most 50 ms).

**Non-Goals:**

- A drainage network finer than the stored rivers. Valleys between ridges come from the noise's shape.
- Hydraulic erosion simulation. It is not a pure, per-point function, so it cannot be computed independently in each tile.
- Changing generation stages or saved documents.

## Decisions

### 1. A mountain field on the stored grid: height above the lowland

Precomputed once per world, like `amplitudeField`, and sampled by uniform B-spline (smooth, never outside its samples' range, no creases).

- **Lowland** `L` = the lowest stored height in a 9×9-cell window (four cells each way, about 230 km), at least 0. A 5×5 window was tried first: on a broad massif its minimum is still high ground, so the summit area got the least relief of all (235 m of amplitude at the highest cell of the test world).
- **Prominence** `P = max(0, h − L)`.
- **Mountainness** `m = smoothstep(300, 1500, P)`.
- **Amplitude** `A = A_plain + m · (MOUNTAIN_SHARE · P − A_plain)`, where `A_plain = 0.25 · range3×3 + 20` (unchanged) and `MOUNTAIN_SHARE` = 0.55 (tuned: 0.5 gave a 20.9 % median slope at zoom 11, just over the bar; 0.55 gives 23 % on both test worlds).

The octave weights (decision 2) sum to at most 1. So the added relief never exceeds `A`, which never exceeds `P` in mountains (spec: "never more than that height"). The fine relief cannot sink a range below its surrounding lowland.

**Alternatives considered:**

- _The tectonic uplift field as mountainness._ It marks where mountains are building, not where they stand. Old ranges and noise-made uplands would stay flat. Height above the lowland is what the eye reads as a mountain.
- _Raising the neighbour-range factor (0.25 → 1)._ At 26 km cells, the 3×3 range of a broad massif's interior is small, so the plateau interiors that most need relief would stay flat.

### 2. The octave spectrum: steep down to a kilometre, convergent below

Octave `k` (from 0) has wavelength `λ_k = heightCell / 2^k` in degrees, converted to metres at the world's mid-latitude. Weights run from `w_0` with ratio `r_k`:

- plains: `w_k = 0.5 · 0.42^k`, exactly as today (they sum to 0.86);
- mountains: `w_k = w_{k−1} · 0.58` while `λ_k ≥ 1 km`, then `· 0.38`, normalised by the infinite sum so `Σ w = 1`.

The fine ratio is 0.38 rather than 0.42: with octaves fading in (decision 4), the first level past a kilometre still holds half of the last steep octave, and at 0.42 the slope it adds was no smaller than the level before.

Slope from octave `k` scales as `w_k · 2^k`: `0.58 · 2 = 1.16` per level, so it grows down to a kilometre, and `0.76` below. The multifractal scaling (decision 3) flattens the growth of what each level adds over the first levels, but the slope the map shows still steepens with zoom (13.9 %, 18.6 %, 22.6 % median at zooms 7, 9 and 11 on the test world), which is what the unit test checks. This matches roughness measured on real ranges, which grows down to the hillslope scale and then flattens.

The ratio depends on `m`, which varies per point, so the weights are computed per sample from the per-level tables for plains and mountains: `w = lerp(w_plain, w_mountain, m)`. That is two cached arrays and one lerp per octave.

**Alternative considered:** one ratio everywhere (0.5). Plains would get rougher, against "Plains stay plains", and mountains would still be too smooth.

### 3. A multifractal blend: rough crests, calm floors

In mountains (`m > 0`):

- Ridges are sharper and reach finer octaves: the broadest octave's lean rises from 0.6 to `0.6 + 0.4·m`, finer octaves lean less by `0.55 + 0.2·m` per octave instead of 0.55, and the crest softness falls from 0.1 to `0.1 − 0.05·m`. Settled by eye: a softness of 0.03 showed the noise lattice as straight creases. The lean is still weighted by today's roughness `clamp((A − 120) / 400)`, so plains (`m = 0`) lean exactly as before.
- Octaves after the first are scaled by `g = clamp(0.2 + 0.8 · (s + 1) / 2, 0.2, 1)` (the floor settled at 0.2 by eye), where `s` is the normalised sum of the coarser octaves so far, from −1 to 1. This is Musgrave's hybrid multifractal: detail piles up on high ground and thins in hollows, which reads as erosion.

Plains (`m = 0`) keep today's sum exactly.

**Alternative considered:** derivative-damped fBm (Quilez). It gives a nice erosion look, but needs analytic noise derivatives that `surfaceNoise` does not provide. Finite differences would triple the cost.

### 4. Octaves fade in over two levels

At level `L`, octaves `0 … L−1` are summed, with the newest (`k = L−1`) at half weight. When the zoom grows by one level, it reaches full weight and a new one starts at half. The relief therefore grows in two steps instead of popping at each tile zoom.

At level 1 the change from level 0 is half the first octave (spec: "at most 60 %", leaving room for the valley fade, which already ramps over three levels). Generalised contours call `elevation(…, reliefLevel)` and get the same fade.

### 5. Valleys deepen with the new amplitude

Valley depth is already `amplitude · min(1.5, 0.6 + 0.15·order)`, so feeding it the new `A` deepens mountain valleys by itself. The 70 % cut cap and the 30 % floor-relief rule stay. The half-width (`cell · (0.06 + 0.05·order)`) is unchanged, which means steeper valley walls in mountains, as wanted. The depth cap of 1.5 is reviewed in apply against the "Valleys cut but do not drown" test.

### 6. Climate in the detail: the warmest month at any height

**The data.** The snapshot gains `summer?: DetailField` (`temperatureSummer`) and the climate's `lapseRate` (default 6.5).

**The method.** Detail gains `warmestMonth(x, y, elevation): number`: the stored summer temperature (bilinear), minus `lapse · (elevation − storedHeight(x, y)) / 1000`, where `storedHeight` is the same Catmull-Rom sample that detailed elevation starts from.

**Without a climate.** With no stored summer temperature (climate not run yet, or an old document), a latitude snowline stands in: `snowline(lat) = 600 + 4600 · cos(lat)^1.5` metres, giving `warmestMonth = lapse · (snowline − e) / 1000`, so 0 °C at the snowline.

It lives in `WorldDetail`, not in rendering, so the pin could report it later. The relief tile only asks.

**Tile inputs.** The tile signature adds `digestField` of the summer temperature, alone, so the climate's other outputs do not rebuild tiles. Climate changes that move the summer temperature therefore rebuild relief tiles, which is needed for snow. (`hashArtifact` now takes only artifact ids, so the lakes, which the signature hashed with `hashArtifact(world, GRAPH_LAKES)` and which have silently given 'missing' since that change, are taken from the `water` stage's recorded hash, now correct.) A height edit already bumps tiles, and climate re-running bumps them once more.

### 7. Relief colours: lowland ramp, rock, then snow

Implemented as `reliefColour(e, t, slope)` in `fieldImage.ts`, where `t` is the warmest month at `e` and `slope` is the unexaggerated slope in m/m:

1. `base = sampleRamp(ELEVATION_RAMP, e)`. The ramp's stops above 2,200 m are replaced by rock greys, darker below and lighter above, because snow is no longer a function of height alone.
2. Above 1,200 m (blend weight `u = smoothstep(1200, 1600, e)`):
   - `rock = u · smoothstep(12, 8, t)`: treeline near the 10 °C warmest-month isotherm;
   - `snow = u · smoothstep(0, −2, t) · (1 − smoothstep(0.6, 0.9, slope))`: none from 0 °C up, as the spec's "below freezing" requires, full from −2 °C; shed between about 31° and 42°.
3. `colour = mix(mix(base, ROCK(e), rock), SNOW, snow)`.

Below 1,200 m, `u = 0`, so colours are exactly the old ramp (spec: lowland colours unchanged). Polar lowland ice is the biome map's job, not the relief map's.

The colour uses the true slope, not the shading's exaggerated one: snow sits on real geometry. Flat ground keeps its unshaded colour exactly, because shading is 1 on flat ground and the colour does not depend on the light.

### 8. Shading exaggeration retuned

`reliefExaggeration(z) = clamp(3 · 2^((11 − z)/3), 2.5, 20)`. It started at `clamp(2 · 2^((11 − z)/3), 1.5, 20)`, but relief under snow, near white, washed out up close. It still decreases with zoom, and is never above 20× (spec). Slope compression (`STEEPEST_SHADED`) and the four lights stay. The tiles test's contrast expectations ("eases off up close", "sunlit not dulled", "away stays readable") must still pass, and slopes in those tests may be re-picked to stay within each scenario's stated range.

### 9. Tests

**Unit tests (zoomDetail):**

- the mountain slope and relief measurement, as in the investigation probe, over the highest stored cell, as a scenario test;
- the plains slope;
- the rewritten "finer levels add less slope": plains from level 2, mountains only for octaves under 1 km;
- the fade-in RMS;
- the bound `|elevation − stored| ≤ A_max` at mountain points, replacing the quarter-range bound test where it applied to mountains;
- level 0 and the coast tests unchanged.

**Unit tests (tiles):**

- lowland colours equal the old ramp below 1,200 m;
- snow and rock on a synthetic snapshot whose summer temperature field is cold in one half and warm in the other;
- a steep face above the snowline is rock;
- the existing seam and shading tests still pass.

**E2E:**

- the whole suite;
- 3D and relief screenshots before and after, kept in the scratchpad for the user;
- the tile budget (relief, vector and DEM medians at most 50 ms).

## Risks / Trade-offs

- **[Steeper mountains multiply contour lines in mountain tiles; vector tiles get heavier and slower]** → Mitigation: the existing 200-level cap per tile widens the interval. Contours already use relief two levels coarser. Measure the vector tile median in the e2e budget test. If it is over budget, raise `CONTOUR_GENERALISATION` in mountains only.
- **[The relief noise makes closed hollows that a real landscape would drain]** → Accepted. The multifractal blend makes hollows shallow and smooth. Real drainage is out of scope.
- **[A large first octave appears at the threshold zoom]** → Mitigation: the fade-in halves it at level 1. The level-1 change is still visible on high ranges. That is intended, since it is the first close-zoom detail.
- **[The latitude fallback snowline looks Earth-like on alien planets]** → Accepted. It only applies when the climate has not run.
- **[Mountains near the coast: negative relief is clamped to 1 m and makes flat terraces]** → Mitigation: the lowland of a coastal range is the sea (`L = 0`), so `P = h` and the relief stays within the ground's height. Only the very edge clamps, as today.
- **[Snow by temperature colours a mid-latitude 2,500 m plateau white where the 2D map was brown before]** → This is intended: it is what the climate says. Lowlands under 1,200 m never change.

## Open Questions

- Settled in apply: `MOUNTAIN_SHARE` = 0.55, a 9×9 lowland window, ratios 0.58 then 0.38, the multifractal floor 0.2, the ridge settings of decision 3, and the exaggeration of decision 8.
- Seen from afar (zoom 7 to 8), a range still reads as a field of even bumps rather than branching ridges and valleys: noise has no downhill order. Relief whose ridges and valleys run downslope (noise stretched along the stored height's gradient) would address it, and would be its own change.
