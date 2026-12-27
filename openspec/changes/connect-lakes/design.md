# Design

## Context

See proposal.md for the symptom. `settleLake` sorts a basin's cells by elevation and takes the first ones until their evaporation matches the inflow, or all of those below the cut rim if it overflows. In the worst lake of both planets and of continents `bench-1` and `bench-2`, every cell has the same stored elevation and lies on sediment.

A prototype outside the repo compared today's lakes with three fixes, on two planets, three continents and three regions:

| World                   | Today: lakes, cells, polygons | Connected by sides, pools kept (chosen) |
| ----------------------- | ----------------------------- | --------------------------------------- |
| planet `pale-lagoon-63` | 86, 5,856, 293                | 87, 6,223, 87                           |
| planet `bench-1`        | 89, 8,568, 149                | 94, 8,278, 94                           |
| continent `bench-1`     | 24, 1,119, 38                 | 24, 1,122, 24                           |
| continent `bench-2`     | 30, 1,866, 50                 | 30, 1,867, 30                           |
| continent `bench-3`     | 19, 1,761, 25                 | 20, 1,484, 20                           |
| region `bench-1`        | 4, 81, 5                      | 3, 78, 3                                |
| region `bench-3`        | 7, 28, 16                     | 5, 23, 5                                |
| region `amber-reef-7`   | 2, 141, 2                     | 2, 141, 2                               |

With the chosen fix every lake is drawn as exactly one polygon. The water stage takes about as long: 187 and 196 ms on the planets, against 212 and 233.

## Goals / Non-Goals

**Goals:**

- One lake, one outline, by construction.
- The same water balance: a lake still stops where it evaporates what reaches it.

**Non-Goals:**

- Relief on lake floors, or changes to how sediment settles.
- Routing water between the pools of a basin.

## Decisions

### 1. Spread from the lowest cell

Order the basin's cells by a flood from its lowest: take the lowest cell on the shore of what is taken, ties broken by cell index, and repeat. Then fill in that order as today. On level ground the lake grows as a compact patch; on uneven ground it covers the same cells as today until it has to climb a saddle.

_Alternative: break ties in the sort by distance from the lowest cell._ This mends dead-level floors only. A floor with two hollows would still give one lake in two places.

_Alternative: smooth the outline until the stripes merge._ The stored cells, the place details and close zoom would still disagree with the drawing.

### 2. Neighbours by sides, not corners

Two cells that touch only at a corner are drawn as two polygons. Spreading over corners too left 5 and 10 lakes in parts on the two planets. By sides, none.

### 3. Keep every pool above the minimum size

An overflowing lake is cut back to the ground below its rim, and that cut can split it. Keeping only the pool around the lowest cell lost up to 45% of a continent's lake cells (`bench-3`: 1,761 to 973), one of them a large lake. So each side-connected pool of at least 3 cells becomes a lake.

- The biggest pool stands for the basin: it keeps today's id, from the cell the basin drains through, and carries the inflow and outflow.
- Every other pool is named after its own lowest cell, has the same kind, and records no inflow or outflow of its own.

## Risks / Trade-offs

- [Continent `bench-3` still loses 16% of its lake cells, and one saline lake turns fresh. The cause is not traced] → Task 1.2 traces it before the fix is settled. If it is the order cells are filled in, it is accepted and recorded; if a pool is lost, it is a bug.
- [A river may leave through the basin's exit while the biggest pool lies elsewhere] → Tests check that every outflow still starts inside a lake. If one does not, the pool nearest the exit carries it.
- [Small lakes vanish where they were scattered cells: 3 on the test regions] → They were never drawn as lakes, only as dots.

## Migration Plan

No format change and no new parameter, as for `join-rivers-where-they-meet`: this mends a defect rather than changing a choice. Rolling back is reverting the commit.
