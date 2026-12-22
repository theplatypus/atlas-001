# Proposal

## Why

The river stage stores reaches whose lines cross, or share a stretch, away from any node they share. The map then shows two rivers where there is one, or an X where water cannot cross. The untouched generator stores 6 such pairs in the `bench-1` region, 8 in the `zoom-detail` region, 62 in the `bench-1` continent and 465 on the `bench-1` planet.

There is no single cause. Routing, smoothing, valley channels, meanders and deltas each move lines on their own, and nothing checks the result against the other rivers:

| Cause                                                                                                                                                                 | `bench-1` region | `zoom-detail` region | `bench-1` continent |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------- | ------------------- |
| **Valley channels.** The confluence routing found is not where the two channels meet, so one river runs on beside or over the other, or a line doubles back on itself | 2                | 7                    | 26                  |
| **Shared mouths.** Rivers joining in the last cell before the sea or a lake get no confluence: each draws its own copy of the last stretch                            | 1                | 1                    | 10                  |
| **Meanders and smoothing.** Lines swing up to half a cell with no regard for a neighbour one cell away                                                                | 3                | 0                    | 9                   |
| **Delta branches.** They fan out from a straight line to the mouth, while the real channel bends across it                                                            | 0                | 0                    | 11                  |
| **Crossing diagonals.** Flow routing sends two neighbouring cells along opposite diagonals of one square                                                              | 0                | 0                    | 6                   |
| **Total**                                                                                                                                                             | **6**            | **8**                | **62**              |

## What Changes

- **Rivers end where they first meet.** A tributary ends at a confluence where its line first meets another river, biggest rivers placed first. The confluence it had moves there, or a new one is added when other rivers still join at the old place.
- **Confluences in mouth cells.** Rivers that join in their last cell meet at a junction there, and one reach runs on to the mouth.
- **Meanders keep their distance.** A meander swings at most 0.4 of the way to the nearest other river.
- **No loops.** A line that doubles back on itself is cut short where it meets itself.
- **Deltas follow their channel.** Side branches peel off the channel as drawn, and one with no clear way to the sea is dropped. Where several rivers join in the mouth's cell, only the biggest can build a delta.
- **Rivers that cross but never join downstream now join.** The smaller one ends on the bigger, and its own mouth goes. This is 3 rivers on the `bench-1` continent.
- **BREAKING**: generated rivers change for the same seed. Saved full worlds keep their stored rivers until regenerated. Recipe saves from older builds report the river stage as different, as they already do for any generator change.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `rivers`: new requirement "Reaches meet only at nodes". "Smooth, meandering lines" limits meanders by the room to other rivers. "Deltas" says how side branches leave the channel and which river may build one.

## Impact

- **Code:** `src/lib/world/generation/steps/rivers.ts`, with the new pass in a module of its own beside it. Flow routing, the skeleton, the water stage and the file format do not change.
- **Worlds:** the stored river graph and lines, and the plains valleys that close zoom carves along those lines.
- **Edits:** a moved river node is still found by its id. Dragging a node by hand can still make lines cross, which stays the user's choice.
- **Tests:** river, delta and skeleton-river unit tests, stage hashes and the generation budget.
- **Coordination:**
  - `close-zoom-water-and-light` keeps whatever crossings are stored. Once this lands there are none to keep, and its test and design note about them can be tightened.
  - `physical-processes` also modifies "Deltas": whichever is archived second starts from the other's text.
