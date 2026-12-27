# Proposal

## Why

Some lakes are drawn as a comb of stripes and dots instead of a body of water. On the planet `pale-lagoon-63`, one salt lake of 641 cells is drawn in about 280 pieces.

A lake is given the lowest cells of its basin until they evaporate what reaches it, whether or not those cells touch. Sediment fills basin floors dead level, so on such a floor every cell ties for lowest, and which ones are taken comes down to the order they were visited in. All five planets and continents measured had such lakes:

| World                   | Lakes | Drawn in several parts | Polygons drawn |
| ----------------------- | ----: | ---------------------: | -------------: |
| planet `pale-lagoon-63` |    86 |                     22 |            293 |
| planet `bench-1`        |    89 |                     21 |            149 |
| continent `bench-1`     |    24 |                      5 |             38 |
| continent `bench-2`     |    30 |                      9 |             50 |
| continent `bench-3`     |    19 |                      5 |             25 |

Regions have it too, mildly: 4 of the 13 lakes on three regions.

## What Changes

- **A lake is one connected body of water.** It spreads outwards from the lowest cell of its basin, always to the lowest cell on its shore.
- **Separate pools are separate lakes.** Where the ground between two hollows of one basin stands above the water, each keeps a lake of its own, with its own surface level and outline. Today they share one record.
- **Pools under 3 cells are not kept**, as for any lake today.
- **BREAKING**: lakes change for the same seed, and with them the rivers that end in or leave them. Worlds saved whole keep their stored lakes until the water stage regenerates. Recipes report the water and river stages as different, as for any generator change.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `hydrology`: "Lakes in basins" makes every lake connected, and says what a basin with several pools holds.

## Impact

- **Code:** `src/lib/world/generation/water/computeWater.ts`, and how `steps/water.ts` names lakes. The rivers stage reads which lake covers a cell, and close zoom and the place details read lakes by index: neither changes.
- **Worlds:** lakes, the discharge below them, rivers and what is drawn from them. Relief, climate and biomes stay the same.
- **Tests:** water, hydrology and river tests, stage hashes, and the fixtures that hold lakes.
- **Coordination:** `spherical-grid` moves the same kernel to another grid. It modifies "Flow routing", not this requirement, and spreading over neighbours carries over as it is.
