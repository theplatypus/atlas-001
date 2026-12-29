# Tasks

## 1. In the world model

- [x] 1.1 Add taking the last edits out of a world and putting them back, with the stages to run and to mark stale (design §1, §2, §4). Verify with "Back to the same world" for every kind of edit in `edits.ts`, on a region, in a test that fails when a new kind has no case.
- [x] 1.2 Cover parameters whose first value is not the stage's default. Verify that undoing a change to the control point count of a new continent brings back that world's own count, and the same for a world loaded from `world-before-hotspots.json`.

## 2. In the editor

- [x] 2.1 Record steps in the store, grouping what one action changes (design §3), and clear the history when the world is replaced. Verify with "A topic reset is one step" and "A new edit ends redo".
- [x] 2.2 Undo and redo with auto-regeneration on and off, and during a run (design §5). Verify with "With auto-regeneration off" and a test that asks twice during a run and regenerates once.
- [x] 2.3 Let go of a selection whose thing is gone. Verify by undoing an added hotspot while it is selected.
- [x] 2.4 Add the buttons and shortcuts (design §6). Verify with "From the keyboard" and "Typing in a field" end to end, and that both buttons have accessible names.

## 3. Check

- [x] 3.1 Time an undo of each kind on a region and a planet in the built app, and record it in the design.
- [x] 3.2 Update the README's "Editor interactions". Run `npm run check`, lint, the unit and end-to-end suites, and `openspec validate undo-edits --strict`.
