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

- [Undo on a planet takes seconds] → The same as the edit it undoes, plus one stage. The status line says what is being undone while it runs.
- [An edit replayed gives another result than the edit applied in place, so undo does not come back to the same world] → The two share one function by design, and the hash scenario checks it for every kind.
- [The river stage must run again to undo a moved river node, where the edit itself ran nothing] → About 0.2 s on a region and 0.8 s on a planet.
