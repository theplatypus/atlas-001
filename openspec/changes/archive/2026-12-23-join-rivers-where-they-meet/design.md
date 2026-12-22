# Design

## Context

See proposal.md for the symptoms and counts. All of this happens in `steps/rivers.ts`, which draws in this order: cell paths, whole-stem smoothing, valley channels, meanders, simplification. Pairs were traced by recording every line after each step.

- **Shared mouths.** A cell whose next cell is sea or lake is classed `mouth` before its inflows are counted, so a confluence there is never a node. Each inflow then appends the same stretch to the shore. The `bench-1` continent has 39 mouths with several inflows; 10 still show as crossings once smoothed. Each inflow is also judged for a delta on the whole mouth's discharge: four deltas there sit on streams carrying 42 to 89 cells of water, against a threshold of 218.
- **Valley channels.** A confluence is one cell, but the channels it joins meet elsewhere, by up to a cell or more. The stage puts the node at the lowest side valley's mouth and sends rivers joining higher up on "down this valley to it" (`downValley`), so they share the main river's channel by design. Where the node lands above the place a reach enters the valley, the line runs past it and doubles back.
- **Meanders.** The swing depends on size and gradient only, up to half a cell. Streams often run one cell apart.
- **Crossing diagonals.** `steepestDescent` picks between near-equal slopes at random (`wander`), and `followRoute` overrides directions along valleys. Either can send two neighbours along opposite diagonals of a square.
- **Delta branches.** `distributaries` aims at the mouth in a straight line; the channel does not.

A prototype of the decisions below ran outside the repo. "Before" is today's generator; both columns ignore rivers that merely end at the same place.

| World                | Before | After | Rivers joined earlier (median, longest) | Mouths lost |
| -------------------- | ------ | ----- | --------------------------------------- | ----------- |
| region `bench-1`     | 6      | 0     | 1 (0.38, 0.38 cells)                    | 0           |
| region `zoom-detail` | 8      | 0     | 8 (0.53, 1.13 cells)                    | 0           |
| continent `bench-1`  | 62     | 0     | 46 (0.47, 8.51 cells)                   | 3           |
| continent `bench-2`  | 52     | 0     | 32 (0.56, 6.20 cells)                   | 4           |
| continent `bench-3`  | 70     | 0     | 39 (0.32, 5.23 cells)                   | 3           |

Every network was still a valid DAG. "Joined earlier" counts moves of more than 0.02 cells.

## Goals / Non-Goals

**Goals:**

- No crossings by construction, whichever step moved the lines, rather than one patch per cause.
- Change nothing where lines do not meet, apart from slightly tighter meanders.

**Non-Goals:**

- Changing flow directions or the discharge field.
- Keeping lines apart after a node is dragged by hand.
- Removing crossings from worlds already saved.

## Decisions

### 1. Join where the lines first meet

This fits the existing spec: nodes go "where the network changes shape", every node but a delta keeps one outflow, and a valley river still runs down its valley's channel. Two rivers sharing a channel are one river.

A pass over the drawn lines, before storage:

1. Take stems, the whole rivers already used for smoothing, in order of the water they carry. A tributary waits until the river it joins is placed.
2. Cut out any loop, from where the line first meets itself to the last place it does. Nodes on the loop move to that place.
3. Walk down the line to the first place it crosses, or comes within 0.01 cell of, a river already placed. End it there, on that river. Two rivers that only end at the same shore point are left alone.
4. Split each river into reaches where others end on it.

_Alternative: move only the confluence of each crossing pair._ It handles two rivers sharing a node, but not three at one node, a river meeting the reach below its confluence, or cousins that join farther down. The pass treats them all alike.

_Alternative: keep the lines apart side by side._ Two channels side by side on one valley floor, about a kilometre wide at most for a 2,000 km² catchment, would be wrong, and close-zoom relief cuts only one.

### 2. A junction in the mouth's cell

Fixed in the classification, before smoothing, so the shared stretch is one reach from the start. The mouth keeps the cell's id, since saved edits name it, and the junction gets a new one. Mouths at the edge of the world have no such stretch and do not change.

### 3. Meanders limited by room

Each point swings at most 0.4 of its distance to the nearest other line before meanders. Two lines that each keep within 0.4 of the gap cannot meet. This prevents false confluences on plains, where the rivers really are apart: on the `bench-1` region it removes all three meander crossings. Plains rivers lose little: drawn length over smoothed length goes from 1.035 to 1.033 on the continent.

Simplification can still move a line by 0.08 cell, which is why decision 1 runs last, on simplified and rounded lines.

### 4. Rivers that cross but never join downstream

The smaller ends on the bigger. Its last cells keep their discharge in the field but no longer show a river: 3 to 4 rivers per continent.

_Alternative: forbid crossing diagonals in flow routing._ This is cleaner at the source, but changes directions and every stage after flow on every world for 6 pairs in 62, and does not help the other causes. It could follow as its own change.

### 5. Deltas

Side branches are drawn after the rivers, as the channel's own line pushed sideways, more and more with distance from the apex, until it meets the sea. Whether a branch exists is still today's test, a straight ray that finds the sea. Several spreads are then tried on its own side, or on the other if no branch is there, and the first clear of every river is kept. The prototype kept all 6 branches on `bench-1` and all 14 on `bench-3`, but two of them ran beside another on the same side; those are now dropped. Trying other angles of today's straight fan instead lost 4 of 6.

Only the biggest inflow of a shared mouth may build a delta. This removes the four misplaced ones on `bench-1` and none on `bench-3`.

### 6. Attributes of moved and new confluences

- **Ids.** The lowest confluence on a river that came from an old node keeps its id, so saved edits still apply. Others are named after that node with a suffix.
- **Elevation.** The lower of the river's height there and the tributary's last node, and never below the next node down. Without this, 6 of about 1,500 joins on the three continents would sit above the tributary's upstream node, by up to 109 m. This also ends the rises between old nodes: 150 reaches of the `bench-1` continent ran uphill, by up to 1,443 m.
- **Discharge, accumulation, order.** A reach between a new confluence and the old one adds the tributary's water. What the tributary gathered below the new confluence stays where the field has it. Strahler orders are computed on the final graph, as today.
- **Close confluences.** Joins within 0.05 cell of each other on a river share a node. The prototype did not do this and left up to 16 such tiny reaches per world, against at most 3 today.

## Risks / Trade-offs

- [The pass costs too much on a planet: relief and river stages share a 2 s budget. The prototype was not tuned and not timed on a planet] → Use a bucket grid one cell wide for the room and for meetings, and check `npm run bench` before and after.
- [The antimeridian: the prototype did not cover it] → Compare lines modulo the world's width, and test the planet scenario.
- [A confluence moves up to 8.5 cells where two paths truly cross far upstream] → This is the real crossing. Most moves are about half a cell.
- [Sharing a node between close joins could bring back a crossing over the last 0.05 cell] → The "No crossings" tests cover it; keep separate nodes where it would.
- [Seeds in delta and sinuosity tests may need new numbers] → Change a seed only when the requirement still holds, and say so in tasks.md.

## Migration Plan

No format change. Saved worlds load as they are, and regenerating the river stage gives the new lines. Rolling back is reverting the commit.
