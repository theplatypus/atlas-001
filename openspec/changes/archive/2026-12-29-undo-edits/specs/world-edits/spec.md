# Spec Delta

## ADDED Requirements

### Requirement: Undoing and redoing edits

The last step taken in the session SHALL be undoable, and the ones before it in turn, back to the world as it was generated, imported or opened. A step is everything one action changed: one edit, or all the parameters it set. Undoing SHALL take the step's edits out of the edit log and leave every artifact as it was before them, once stale stages have run. Undoing a parameter SHALL bring back the value it had, whether or not that is the stage's default.

A step undone SHALL be redoable, with the same edits and identifiers, until a new edit is made. The history SHALL be emptied when the world is replaced, and SHALL NOT be saved with it.

Undoing and redoing SHALL follow the auto-regeneration setting as edits do: the edited artifact is brought up to date, and the stages after it regenerate at once or are marked stale. Asked for during a run, they SHALL wait for it to end.

#### Scenario: Back to the same world

- **WHEN** an edit of any kind is made on a region, the world regenerates, and the edit is undone
- **THEN** every artifact has the hash it had before the edit, and the edit log no longer holds the edit

#### Scenario: Redoing

- **WHEN** a hotspot is added, then moved, both are undone, and both redone
- **THEN** the hotspot is where it was moved to, with the identifier it had, and every artifact has the hash it had before the undo

#### Scenario: A topic reset is one step

- **WHEN** a topic with three changed parameters is reset and that is undone once
- **THEN** all three have their changed values again, and the world has regenerated once

#### Scenario: A new edit ends redo

- **WHEN** an edit is undone and another is made
- **THEN** nothing can be redone

#### Scenario: With auto-regeneration off

- **WHEN** auto-regeneration is off, a control point is moved and the move is undone
- **THEN** the control point is back where it was, the control points are valid, and the regions stay stale until they are run

#### Scenario: Exported after an undo

- **WHEN** a valley is removed, the removal is undone, and the world is exported as a recipe and opened again
- **THEN** the valley is there, and no stage is reported as different

### Requirement: Undo and redo controls

The map SHALL have an undo and a redo button, each naming the step it would act on, and disabled when there is none. Ctrl+Z, or Cmd+Z on a Mac, SHALL undo; the same with Shift, or Ctrl+Y, SHALL redo. The shortcuts SHALL do nothing to the world while a text or number field has the focus or a dialog is open. The status line SHALL say what was undone or redone.

#### Scenario: From the keyboard

- **WHEN** a control point is dragged and Ctrl+Z, or Cmd+Z on a Mac, is pressed
- **THEN** the point goes back, the world regenerates, and the status line says the move was undone

#### Scenario: Typing in a field

- **WHEN** the seed field has the focus and Ctrl+Z, or Cmd+Z on a Mac, is pressed after an edit
- **THEN** the edit stays
