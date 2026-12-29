# Proposal

## Why

Nothing can be undone. One drag of a control point can move a coast, a mountain range and every river behind it, and the only way back is to drag it to about where it was. Removing a valley, a hotspot or a control point cannot be reversed at all. People will not experiment in an editor that punishes it.

The edit log already makes this cheap: edits are replayed after their stage, so a world without its last edit is the log without its last entry, regenerated.

## What Changes

- **Undo and redo**, with Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z and Ctrl+Y, and two buttons on the map that name what they would undo or redo.
- **Everything that changes the world can be undone:** every kind of edit, and parameters. What one action changed together, such as resetting a topic, is undone together.
- **An undone edit leaves the log.** Exports, recipes and the edit count are as if it had never been made. A new edit clears what could be redone.
- **For the session:** the history starts empty when a world is generated, imported or opened.
- **Not undoable:** choices of view, and replacing the world, which `keep-worlds-safe` covers.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `world-edits`: new requirements for undoing and redoing edits, and for the controls.

## Impact

- **Code:** `src/lib/world/model/` gains taking the last edits out of a world and putting them back. `editorStore.svelte.ts` records what each action did, and the map gains the buttons and shortcuts.
- **File format:** unchanged.
- **Speed:** undoing costs a regeneration, as the edit did, plus the edited stage itself: about a second on a region, several on a planet.
- **Tests:** unit tests for each kind of edit, and an end-to-end test.
