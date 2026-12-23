# Proposal

## Why

Four of the shortcuts listed under "Known simplifications" in `README.md` now decide how the land looks:

- **Nothing is deposited.** The skeleton's stream power only removes rock (`skeleton/solver.ts`), so lowlands are left uncut rather than filled. There are no alluvial plains, no fans at the foot of a range, and deltas are lines drawn on an unchanged coast.
- **Glaciers ignore the climate.** The climate stage runs after the elevation it depends on, so ice follows `latitudeSnowline` alone (`generation/snowline.ts`). A dry range is glaciated like a wet one, and valleys are cut by drained area, not by the rain that falls on them.
- **Flow is D8 everywhere.** Each cell sends all its water to one neighbour, so drainage on flat ground is as crisp as in a gorge.
- **The climate does not keep its water.** Rain falling on land is not taken out of the air (`climate/computeClimate.ts`), lakes give nothing back to the air, and evaporation comes from the mean temperature alone (`potentialEvaporation` in `water/computeWater.ts`).

The relief skeleton has just landed and its mountains are where the eye goes first. The processes above are what make the land around and below them believable. Performance work is deferred to a later change, so this one adds processes, measures what each costs, and keeps that cost within the estimates in `design.md`.

## What Changes

The change lands in four groups, in this order. Each group can be merged and tested on its own. Each has a neutral setting that gives today's world bit for bit, and saved worlds load with that setting.

1. **A climate that keeps its water** (climate and water stages):
   - the air loses exactly the water that falls as rain, gains what the sea, lakes and land evaporate, and carries the rest on;
   - potential evaporation comes from the seasonal temperatures the climate already makes (warmest month, coldest month, mean), month by month, and is output as a new field;
   - the climate reads the flow stage's filled basins, estimates which hold lakes, and lets those lakes give water back to the air;
   - switches: "Conserve moisture" (on for new worlds) and the evaporation model ("Seasonal" for new worlds, "Mean temperature" as today).
2. **Climate before relief** (skeleton stage):
   - the skeleton stage runs a coarse preliminary climate, at a quarter of the height grid's resolution, on the land before valleys are cut;
   - with "Snowline" set to "Climate" (new worlds; "Latitude" is today's), glaciers follow a mass balance from that climate: snow from the precipitation of the cold months, melt from the warm months' temperatures at the ground's height. A dry range has a higher equilibrium line and less ice;
   - "Rain-driven erosion" (0 to 1, default 1) weights the stream power's drained area by runoff, so wet flanks are cut deeper than dry ones;
   - the preliminary runoff is stored, so the height stage can use it for deposition;
   - the skeleton reads the climate stage's parameters, so changing one regenerates the relief.
3. **Sediment and deltas** (height stage):
   - a transport-limited deposition pass on the stored grid, after the skeleton is sampled, carried down the skeleton's valleys as the rivers are;
   - its sediment is the rock the skeleton removed (target minus stored elevation), scaled by "Deposition" (0 to 3, default 1);
   - sediment settles where the slope can no longer carry it: fans at mountain fronts, graded alluvial floors, and closed basins filled towards, never above, their spill point;
   - sediment reaching the sea builds **delta lobes**: shallow sea cells next to a big mouth are raised above the sea, which makes them land downstream, as it does islands. A new field records where they are;
   - the sediment thickness is stored, and close zoom keeps alluvial floors flat, with the rivers and lakes still cut into them;
   - a river that runs out over a lobe starts its delta at the lobe's root and ends its branches at the lobe's shore, under the rules that keep rivers from meeting anywhere but at a node.
4. **Diffuse flow on flat ground** (flow and water stages):
   - multiple-flow-direction routing (MFD, with an exponent that grows with slope) splits water among lower neighbours;
   - this applies only on land that is not filled, not burned by a skeleton valley, and below a channel area ("Channel area", default 0.3 deg²);
   - channels, burned valleys and filled basins stay D8, so the river network stays a valid single-direction DAG with crisp lines;
   - "Diffuse flow" (0 to 1, default 1) turns it on.

- **Saved worlds.** A world saved before this change loads with every switch at its neutral value, so it regenerates as it was made. Turning a switch on regenerates from the stage that owns it.
- **Not in this change**, deliberately:
  - erosion of the plains and hillslope diffusion outside the finishing erosion at close zoom;
  - coastal processes other than delta lobes: no longshore drift, spits or barrier islands, and no wave or tide shaping of the lobes;
  - moraines, fjords and an ice-flow model;
  - meridional moisture transport and feedback from moisture to temperature;
  - two-way coupling within one run: the preliminary climate is not refined by the final relief;
  - performance work, beyond keeping each group's added time within the estimates in `design.md`.

## Capabilities

### New Capabilities

None. Every process extends an existing capability.

### Modified Capabilities

- `climate`:
  - rainfall advected with conservation of water, recycling over land, and lakes as sources;
  - a new potential evaporation from the seasons, output as a field.
- `hydrology`:
  - flow routing with diffuse flow on flat, unchannelled ground;
  - discharge from the seasonal potential evaporation, split the same way as the flow.
- `relief-skeleton`:
  - a preliminary climate before the skeleton;
  - glaciers from a climatic mass balance rather than a latitude snowline;
  - erosion from runoff-weighted drainage.
- `terrain`:
  - sediment deposition (fans, alluvial floors, filled basins);
  - delta lobes;
  - the stored-mountains requirement lets the coast move at delta lobes only.
- `rivers`:
  - a delta on a lobe starts at the lobe's root and ends at the lobe's shore;
  - a river starts no earlier than the channel area.
- `zoom-detail`: alluvial fill keeps close-zoom floors flat, and only rivers and lakes cut below the sediment surface.
- `generation-pipeline`: the skeleton depends on the climate's parameters, and the climate on the flow stage's filled surface.
- `world-model`: a saved world without the new parameters regenerates as it was made.

`biomes` has no requirement change: the Whittaker lookup is unchanged, and only the rainfall it reads moves.

## Impact

- **New code:**
  - `generation/climate/evaporation.ts`: monthly potential evaporation from mean, warmest and coldest month;
  - `generation/climate/lakes.ts`: the climate's lake estimate, reusing the water stage's basin fill;
  - `skeleton/preclimate.ts`: the preliminary climate grid and point sampling;
  - `skeleton/massBalance.ts`: the glacier mass balance;
  - `generation/height/deposition.ts`: routing, transport capacity, fill and delta lobes;
  - `generation/flow/mfd.ts`: the slope-dependent partition, shared by flow and water.
- **Changed code:**
  - `climate/computeClimate.ts`, `climate/types.ts`, `steps/climate.ts`;
  - `water/computeWater.ts`, `steps/water.ts`;
  - `skeleton/generate.ts`, `skeleton/solver.ts`, `skeleton/relief.ts`, `skeleton/types.ts`, `steps/skeleton.ts`;
  - `height/computeHeight.ts`, `height/types.ts`, `steps/height.ts`;
  - `flow/computeFlow.ts`, `flow/types.ts`, `steps/flow.ts`;
  - `steps/rivers.ts` and `rivers/deltaBranch.ts` (deltas, channel threshold);
  - `detail/snapshot.ts` and `detail/detail.ts` (alluvial fill);
  - `serialization/migrate.ts` (neutral values for saved worlds);
  - the parameter panel's layout and the wiki pages, for the new parameters;
  - the editor's field views for sediment, delta land and evaporation.
- **New fields:**
  - `evaporation`, in the moisture artifact;
  - `sediment` and `deltaLand`, in the height artifact;
  - `preclimateRunoff`, in the skeleton artifact, at a quarter of the height resolution;
  - `flowDiffuse`, in the flow-direction artifact: which cells split their water.

  On a planet, they should add 3 to 4 MB to a `.world` file of 44 MB, most of it `evaporation`, since a temperature field takes 2.7 MB there. The file must stay under the 50 MB of the world-model spec. A recipe holds no field, so it stays at a few kilobytes.

- **Time**, estimated in `design.md` and measured per group:
  - about +45 to +80 ms on a region;
  - about +110 to +195 ms on a continent;
  - about +1.0 to +1.5 s on a planet.

  Region and continent are already over their budgets, so the deferred performance change has to absorb this too.

- **Tests:**
  - water-budget closure, recycling and lake feedback in the climate;
  - seasonal evaporation;
  - the mass balance and climate-driven ice;
  - runoff-weighted erosion;
  - deposition volume, fans, basin fill and delta lobes;
  - the MFD partition and its DAG invariants;
  - bit-for-bit equality with every switch neutral;
  - saved-world loading.
- **Other changes in flight:**
  - `close-zoom-water-and-light` is nearly done in its own branch. It adds detailed lakes and an inner river channel to `detail.ts`, the file group 3 changes, so it lands first and group 3 builds on it. The two touch no requirement in common.
  - `spherical-grid` would replace the grid that deposition, MFD and the climate's row walk run on. This change goes first, so it is `spherical-grid` that ports them. Both modify "Whole-world serialization" and "Flow routing": it starts from the text this change leaves.
- **Landed since this was proposed**, and taken into account:
  - `calibrate-relief-skeleton`, which tuned constants this change's group 2 feeds;
  - `land-from-elevation`, which makes land the ground above the sea, so lobes need no rule of their own;
  - `binary-world-format`: version 2 files, recipes, and control points from a Poisson-disc sampler;
  - `join-rivers-where-they-meet`, which rewrote the "Deltas" requirement and how branches are drawn: a lobe's delta follows the same rules.
