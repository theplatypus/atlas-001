# Design

## Context

- Every edit goes through `recordEdit`, which appends it to `world.edits` and applies it in place. Editing marks only the stages after it stale.
- When a stage runs, the edits aimed at its output are replayed on the fresh result.
- Parameters are edits too, aimed at `@params`, which no stage outputs: they are never replayed, and nothing records the value they replaced. A world's first values may not be the stage's defaults either, since `createWorld` sizes some to the world and `migrateLoaded` fills in others.

## Goals / Non-Goals

**Goals:**

- After an undo, the world is the one from before the edit, by the hash of every artifact.
- No inverse written for each kind of edit, so a new kind can be undone without more work.

**Non-Goals:**

- Undoing edits made before the world was opened. The log holds them, but not the parameter values they replaced.
- Undoing one edit in the middle of the history.

## Decisions

### 1. Take the edit out and run its stage again

To undo, remove the edit from the end of the log. If the artifact it targets is valid, run the stage that makes it, which replays the edits left. That leaves the artifact valid and the stages after it stale, exactly as editing does, and they follow the auto-regeneration setting. If the artifact was already stale, only the log changes: its next run leaves the edit out.

_Alternative: an inverse for each kind of edit._ Moves are easy, but removing a valley drops a tree of anchors, and a land override stamps cells whose old values are gone.

_Alternative: keep the artifacts from before each edit._ Undo would be instant, but a planet's fields are about 100 MB for each step kept.

### 2. Parameters remember what they replaced

The history entry of a parameter holds its value from before, or that it had none. Undoing puts that back and marks the same stages stale as setting it does. This stays in the session, so the file does not change.

### 3. One action, one step

The store opens a step, records edits, and closes it. Resetting a topic and choosing a geometry detail set several parameters and are one step. The history holds steps, and since undo always takes the latest, their edits are always the end of the log.

### 4. Redo puts back the same edits

The edits removed are kept as they were, ids included, so a hotspot added, undone and redone has the same id, and later edits naming it still work. Id counters never go back.

### 5. While a run is going

An undo asked for during a run waits for it to end, as a regeneration does today. Several asked for are done one after the other, then the world regenerates once.

### 6. Shortcuts leave text alone

While a text or number field has the focus, the shortcuts are the browser's. The open wiki keeps them too.

## Risks / Trade-offs

- [Undo on a planet takes seconds] → Up to 7.6 s, less than most of the edits it undoes: see Timings. The status line says what is being undone while it runs.
- [An edit replayed gives another result than the edit applied in place, so undo does not come back to the same world] → The two share one function by design, and the hash scenario checks it for every kind.
- [The river stage must run again to undo a moved river node, where the edit itself ran nothing] → The stage takes 0.1 s on a region and 0.7 s on a planet; with the map redrawn, the undo takes 0.2 s and 1.9 s.

## Timings

Seconds from asking to the end of the run, map redraw included, with auto-regeneration on. Production build in headless Chromium on an Apple M3 Pro with other work running (load 4 to 10). Region: median of three. Planet: one run.

| Edit                                    | Region: edit | Region: undo | Planet: edit | Planet: undo |
| --------------------------------------- | ------------ | ------------ | ------------ | ------------ |
| `moveControlPoint`                      | 1.2          | 0.95         | 11.6         | 7.1          |
| `addControlPoint`                       | 1.1          | 0.98         | 11.0         | 7.6          |
| `removeControlPoint`                    | 1.0          | 1.0          | 11.1         | 7.1          |
| `setControlPointLock`                   | 0.04         | 0.07         | 0.63         | 1.2          |
| `overrideRegionLandState`               | 1.1          | 1.00         | 10.3         | 6.9          |
| `moveRiverNode`                         | 0.05         | 0.18         | 0.69         | 1.9          |
| `setPlateMotion`                        | 1.1          | 0.90         | 10.2         | 6.7          |
| `moveHotspot`                           | 1.1          | 0.89         | 9.5          | 6.2          |
| `addHotspot`                            | 1.1          | 0.90         | 9.5          | 6.2          |
| `removeHotspot`                         | 1.1          | 0.89         | 9.6          | 6.3          |
| `moveSkeletonAnchor`                    | 0.70         | 0.99         | 8.5          | 5.6          |
| `removeValley`                          | 0.69         | 0.98         | 8.6          | 5.7          |
| `setStepParameter`, highest elevation   | 1.00         | 0.92         | 9.2          | 6.2          |
| `setStepParameter`, control point count | 1.1          | 1.0          | 10.8         | 7.1          |

An edit that regenerates draws the map twice, once when made and once at the end; its undo draws it only at the end. Undo takes longer than the edit where the edit runs no stage or, on a region, where its own stage is a large part of the run.
