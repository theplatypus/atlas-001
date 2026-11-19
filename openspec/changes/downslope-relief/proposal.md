# Proposal

## Why

Mountain relief now has real slopes up close, but from afar (zoom 7 to 9) a range reads as a field of even bumps and closed hollows: the relief noise is isotropic and has no downhill order. Real ranges read as ridges and valleys running down from the high ground, and the stored world already knows which way is down.

## What Changes

- **Mountain relief runs downslope.** On mountainous ground that slopes at the stored scale, the broad octaves of the added relief are elongated along the stored ground's downslope direction. Ridges (spurs) and valleys then run down from the crest and fan out around a massif.
- **Finer octaves are elongated less.** Each finer octave is stretched less than the one before, and octaves under a few kilometres stay isotropic. Small valleys can then meet the larger ones at an angle, so ridges branch instead of running parallel.
- **No orientation where the ground does not slope.** On summits, plateaus and saddles of the stored field, the stretch fades out smoothly and the relief stays as it is today. Orientation is continuous across the stored crest lines and valley lines, so no seam or crease shows where the slope turns.
- **Plains are unchanged.** The orientation only applies where the ground is mountainous, as decided by the mountain field.
- **The amount of relief is unchanged.** Amplitude, spectrum, fade-in, valleys and coast rules stay as mountain-relief left them. The spec's mountain slope and relief measures still hold.
- **The stored world is unchanged.** Level 0, saved documents and generation stay as they are.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `zoom-detail`: "Detailed elevation agrees with the coast" gains a downslope orientation for mountain relief, as it reads after mountain-relief. It also gains scenarios for ridges running downslope, no orientation on flat stored ground, and no crease where the slope direction turns.

## Impact

- **Prerequisite:** mountain-relief (and add-3d-terrain) archived first, so the main `zoom-detail` spec holds the requirement this change modifies.
- **Code:**
  - `src/lib/world/detail/detail.ts`: an orientation field on the stored grid and oriented sampling of the broad mountain octaves;
  - possibly a helper next to `surfaceNoise.ts` that samples noise stretched along a fixed set of directions, on the plane and on the sphere.
- **Tests:**
  - zoomDetail unit tests: orientation measured on a range's flanks, isotropy on flat ground, no crease across stored crest lines;
  - the existing mountain measures re-run;
  - before and after screenshots.
- **Performance:** a few more noise evaluations for the two to three broadest octaves on mountain ground only. The tile budget stays a 50 ms median per kind.
- **Not affected:** plains, level 0, coast, valleys along stored rivers, colours, shading, 3D terrain code, saved worlds.
- **Out of scope:**
  - a real drainage network or erosion simulation;
  - valleys that deepen continuously downstream;
  - new rivers.
