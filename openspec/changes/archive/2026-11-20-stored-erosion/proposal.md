# Proposal

## Why

Mountains today are a smooth bump of tectonic uplift with ridged noise laid on it, and rivers are traced over the result without shaping it. Ranges read as blobs, with no main valleys between their massifs, and rivers wander across slopes instead of running in valleys they carved. Real ranges are shaped by the water that drains them: valleys branch into every massif, and the rivers lie at their floors. The flow routing that would drive such erosion already exists in the pipeline.

This is the first of three changes on the `organic-elevation` branch: stored erosion, then relief inside plates (`intraplate-relief`), then gullies at close zoom (`erosion-noise`, replacing the paused `downslope-relief`). It comes first because the other two build on an eroded stored field.

## What Changes

- **The stored elevation is carved by rivers.**
  - The height stage erodes the terrain it generates before handing it on. Water drains each cell's area downhill, and ground wears down faster where more water runs and the slope is steeper (the stream-power law).
  - Over the run, valleys cut back into every range and branch.
  - Massifs separate into ridges and spurs between main valleys, and outlines become organic instead of smooth.
- **Erosion only wears ground down.** No cell rises, and the coast does not move: land stays land and the sea floor is left as it is.
  - Summits, which drain little, lose little. The highest peaks stay close to the maximum elevation.
  - Plains, which are nearly flat, barely change.
- **Rivers lie in their valleys.**
  - The flow stage is unchanged, and traces water over the eroded field.
  - Rivers then follow the valleys erosion carved, and the stream networks of ranges become branching rather than parallel.
- **One new height parameter, "Erosion".** It sets how much the land is worn, from 0 (none: today's terrain exactly) upwards.
  - New worlds have it on.
  - Worlds saved before it existed have no value, which means none, so they regenerate as before.
- **Nothing new is saved.** The eroded field replaces the stored elevation in place, so saved documents are no larger.
- **Region elevation statistics** are taken from the eroded field.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `terrain`:
  - a new requirement: the stored elevation is eroded by the water that drains it, only lowering land and never moving the coast, so rivers run in valleys;
  - "Mountains from tectonics only" now holds after erosion: the highest peaks stay close to the maximum elevation, which remains a ceiling.

## Impact

- **Code:**
  - `src/lib/world/generation/height/`: an erosion pass after the terrain is built, in the height kernel (worker or inline), with region statistics computed after it;
  - the priority-flood, D8 and accumulation of `src/lib/world/generation/flow/computeFlow.ts`, shared rather than copied;
  - the height step's parameters and help text.
- **Downstream stages** are re-run on the new field as usual: flow, rivers, water, climate, biomes. Rivers, lakes and biomes move where valleys now are.
- **Close-zoom detail** reads the eroded stored field. Its relief amplitude follows local relief, which erosion increases along valleys, and its river valleys now sit in stored valleys.
- **Performance:** the height stage takes longer, more on a planet's 1536-wide grid than on a region's 256-wide one. The design sets budgets.
- **Tests:** terrain unit tests for erosion's guarantees, existing pipeline, hydrology and zoom-detail tests re-run, and before and after screenshots.
- **Not affected:** the land mask and coast, plates and tectonics, the flow stage's code, saved documents' format, and the detail model's code.
- **Out of scope:**
  - sediment deposition (alluvial plains, deltas built by sediment);
  - erosion driven by the climate's rainfall rather than drained area;
  - hillslope processes beyond what the noise already gives;
  - relief inside plates and close-zoom gullies, which are the next two changes.
