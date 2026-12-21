# Proposal

## Why

Writing the parameter wiki meant checking every parameter against the code, and some did not do what their summary or specification says. One is a bug: with "Fill epsilon" at 0, which its slider allows, filled hollows are left dead flat, water stops in them and rivers end inland, although the specification says water always drains. In the others the behaviour is intended and the text describing it is wrong.

## What Changes

- **Water drains at any fill epsilon.** Where the epsilon is 0, or too small for a stored height to hold, the filled surface rises by the least it can. Worlds with the default epsilon do not change.
- **Maximum depth is the depth of the ocean basins.** Trenches go below it, as real ones do and as "Trenches deepen the sea" already asks. The specification said nothing could; holding trenches to it would flatten them.
- **Strike alignment defaults to 0.2 in the specification**, as it has in the code since `calibrate-relief-skeleton` tuned it.
- **Summaries say what the parameter does**: continent bias on a planet, max depth, trench depth, relief variation and tectonic influence at 0, skeleton variation, attempts per point, river simplification, border points.
- **Border points moves from Map drawing to Land & sea**, beside the border curvature and noise it belongs with: it changes the regions and reruns nearly every stage. The Detail setting still sets it.
- **Searching "fjord" no longer finds Glaciation**, which never cuts below 200 m and so makes none.

Out of scope: letting glaciers cut fjords, and any change to how a world with default parameters comes out.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `hydrology`: water drains at any fill epsilon, 0 included.
- `terrain`: the maximum depth bounds the ocean basins, not the trenches.
- `relief-skeleton`: the default strike alignment is 0.2.

## Impact

- `src/lib/world/generation/flow/computeFlow.ts`: the depression fill.
- `src/lib/world/generation/steps/*.ts`, `src/lib/editor/paramLayout.ts`: summaries, one placement, one alias.
- `src/lib/wiki/pages/`: the land, drawing and valleys pages. Builds on `parameter-wiki`.
- Saved worlds with fill epsilon at 0 get different rivers when regenerated. No others change.
