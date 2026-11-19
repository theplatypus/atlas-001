# Proposal

## Why

Seen in 3D, mountains are smooth domes. Measured at the world's highest range, detailed ground has a median slope of about 3 % at every zoom, and a 16 km view holds only 260 m of relief, where real ranges show 40–50 % slopes and 1.5–2.5 km of relief.

The cause is in the detail model:

- **Sub-cell relief is capped.** It is limited to a quarter of the elevation range among neighbouring stored cells, plus 20 m. The stored cells are 26 km across, so this leaves very little.
- **Finer octaves add less and less slope.** Each one weighs under half the one before, so slope fades as one zooms in.

The 2D map hid this by exaggerating slopes 5× to 60× in its shading. The colours add to the flat look, because whole ranges above 4,400 m turn one even white.

## What Changes

- **Mountains get mountain relief at scales below the stored cell.** On mountainous ground, detailed elevation gains ridges and valleys from the stored cell's scale down to about a kilometre:
  - their size follows how far the mountain stands above the lowland around it (hundreds to thousands of metres), not the neighbour range;
  - each octave keeps more than half the weight of the one before down to about a kilometre, so slopes steepen as one zooms in, as on real ranges;
  - below that, octaves weigh less than half again, so slope still converges;
  - the relief is rough on high ground and calmer in valleys;
  - each new octave fades in over two levels of detail instead of appearing at full size.
- **Plains are unchanged.** Plains keep their quiet relief and its current bound.
- **River valleys deepen with the new relief.** Valleys along the stored rivers scale with the larger mountain relief. They still never cut below 30 % of the ground's height.
- **Snow and rock on the relief map:**
  - snow lies only where the warmest month stays below freezing at the detailed elevation (the stored summer temperature, corrected by the lapse rate), so the snowline follows the world's own climate;
  - steep faces stay bare rock even above the snowline;
  - between the treeline and the snow, the colours are rock tones;
  - without a climate, the snowline falls back to one based on latitude;
  - lowland colours are unchanged.
- **The relief shading's exaggeration is retuned down** now that slopes are real, still easing off as one zooms in.
- **Close-zoom tiles follow the climate,** because snow depends on it.
- **The stored world is unchanged.** Level 0, saved documents, the generation pipeline and its stages stay exactly as they are.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `zoom-detail`: "Detailed elevation agrees with the coast" changes:
  - mountains get relief sized by their height above the surrounding lowland instead of the neighbour-range bound;
  - the octave spectrum steepens down to about a kilometre and converges below it;
  - new octaves fade in;
  - the scenarios become measurable mountain slopes and relief, and slopes that converge past the kilometre scale.
- `map-view`: "Relief drawn from elevation tiles" changes:
  - colours: elevation colours in the lowlands, rock above the treeline, snow by the warmest month's temperature at the detailed height, bare rock on steep faces;
  - a retuned exaggeration;
  - "flat ground keeps its colour" now means its unshaded colour.

## Impact

- **Code:**
  - `src/lib/world/detail/detail.ts`: a mountain amplitude field, the octave spectrum, a multifractal blend, octave fade-in, valley depth.
  - `src/lib/world/detail/snapshot.ts`: the stored summer temperature, with its stored elevation already present.
  - `src/lib/rendering/fieldImage.ts`: a relief colour function (elevation, temperature, slope) and the retuned `reliefExaggeration`.
  - `src/lib/rendering/tiles/reliefTile.ts` and `tileSignature.ts`: the climate joins the tile inputs.
- **Tests:**
  - zoom-detail unit tests: "finer levels add less slope" is rewritten, and mountain-slope and relief measurements are added;
  - shading and colour tests for snow and rock;
  - e2e relief and 3D tests re-run.
- **Performance:** about the same per sample (one more spline sample and one temperature sample). The tile budget stays a 50 ms median.
- **Not affected:** saved worlds, far-zoom drawing (level 0), contours' generalisation scheme, 3D terrain code.
- **Out of scope:**
  - drawing more rivers (new valleys come from relief noise, not a new drainage network);
  - glaciers as features;
  - a hillshade light that follows the camera.
