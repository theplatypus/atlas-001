# Baseline

The worlds as they were before the `physical-processes` change (commit `bb5a242`), to compare each of its groups with. Shares are of the land's area.

|                            | region, bench-1 | region, terrain | continent, bench-1 | continent, terrain |
| -------------------------- | --------------: | --------------: | -----------------: | -----------------: |
| Mean land rainfall (mm/yr) |            1020 |             978 |               1144 |               1310 |
| Rain 0–100 mm              |           0.0 % |           0.0 % |              0.0 % |              0.0 % |
| Rain 100–250 mm            |           0.0 % |           6.0 % |              0.5 % |              3.6 % |
| Rain 250–500 mm            |          14.7 % |          15.0 % |             17.3 % |             10.1 % |
| Rain 500–1000 mm           |          45.7 % |          38.6 % |             37.6 % |             33.5 % |
| Rain 1000–1500 mm          |          24.3 % |          25.7 % |             23.2 % |             21.9 % |
| Rain 1500–2000 mm          |           9.5 % |           8.9 % |              9.6 % |             12.0 % |
| Rain 2000–3000 mm          |           4.9 % |           5.2 % |              7.4 % |             12.5 % |
| Rain 3000–4000 mm          |           0.7 % |           0.6 % |              2.8 % |              4.2 % |
| Rain over 4000 mm          |           0.2 % |           0.0 % |              1.6 % |              2.1 % |
| Lakes                      |               5 |               6 |                 36 |                 40 |
| Lake area (deg²)           |            7.53 |            9.29 |              85.53 |              82.29 |
| Glaciated anchors          |      0 of 36463 |    261 of 23523 |      3982 of 35077 |      3520 of 31407 |
| Land below 200 m           |          26.5 % |          19.1 % |             21.1 % |             21.2 % |

## Hashes

- [`hashes-before.json`](hashes-before.json): `npm run hashes -- --contents`, region, continent and planet of `bench-1` to `bench-3`. It holds one hash per field, graph and set of geometries, because a new field in an artifact changes the artifact's own hash.
- [`before.json`](before.json): the same hashes, and the numbers above, for the four worlds here.

The river fix `934b3ed` was merged during this change, and it draws rivers differently in every world. `hashes-before.json` was recorded again with it, and with one small fix that follows from it: a river starting at its valley's mouth no longer runs a little back up the valley first (`steps/rivers.ts`). That fix applies to saved worlds too. It alone changes a few junctions, in the rivers of the three continents and the three planets; nothing else of this change does. The river hashes in `before.json` are from before it.

The change `connect-lakes` makes every lake one body of water, in saved worlds too. In the four recipes here it changes only the lakes, the discharge and the rivers, whose hashes in `tests/unit/fixtures/before-physical-processes.json` were recorded again with it. `hashes-before.json` was not: its regions and continents already differed from the land mask on.

To check that the saved-world settings still give these worlds:

```
npm run hashes -- --contents --saved --diff docs/physical-processes/hashes-before.json
```

Hashes only compare within one JavaScript engine. Chromium and Node round some functions differently, so a recipe saved by Node opens in the browser "regenerated with differences", before this change as after it.

## Worlds

[`recipes/`](recipes/) holds the four worlds as recipes, saved before the new parameters existed.

## Time

`npm run bench`, Node, inline kernels, load average about 3 to 5 (medians, ms):

```
stage               region  continent     planet
controlPoints            4          8         68
regions                  7         19        101
landMask                33        140       1106
plates                   1          3         12
tectonics               31         65        335
hotspots                 0          0          0
intraplate              12         31        171
skeleton               710        607        717
height                 525        679       1781
coastline               12         21        113
relief                  16         43        234
flow                    35         91        518
climate                 38         90        587
water                    9         20        110
rivers                 119        354       1209
biomes                  13         31        118
biomeMap                20         65        425
total                 1661       2395       8121

region: total 1661 ms (budget 1000), relief stages 1388 ms
continent: total 2395 ms (budget 2000), relief stages 1731 ms
planet: total 8121 ms (budget 5000), relief stages 4225 ms (budget 2000)
row kernels inline
```

Region, continent and planet are all over their budgets before this change.

## Screenshots

Taken from a build of this checkout, never from a server that happens to be running:

```
SHOTS="before --recipes docs/physical-processes/recipes" npx playwright test -c scripts/physical-screenshots.config.ts
```

They are in [`before/`](before/): `<world>-<shot>-<view>.jpg`. Shots are the world at zoom 4 (`z4`), its highest ground at zooms 7 and 10 (`z7`, `z10`) and the same ground tilted (`3d`). The river view shows the mouth of the largest river instead. The places are in [`sites.json`](sites.json), so later sets show the same ones.
