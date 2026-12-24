## ADDED Requirements

### Requirement: Saved fields name their grid

A field saved in a world file SHALL be read on the grid the file names for it, and on the regular longitude-latitude grid of its width, height and extent where it names none. A field on a longitude-latitude grid SHALL be saved without naming it. Loading a field on a grid this build does not know, or whose size does not match its grid, SHALL fail with an explicit error that names the field and its grid, whichever format version the file is in.

#### Scenario: A field on an unknown grid

- **WHEN** a file holding a field whose grid this build does not know is loaded
- **THEN** loading fails with an error naming the field and its grid as unsupported

#### Scenario: A field of the wrong size for its grid

- **WHEN** a file holding a field whose number of values does not match its grid is loaded
- **THEN** loading fails with an error naming the field

#### Scenario: Files from before grids had names

- **WHEN** a world file saved before this requirement, of format version 1 or 2, is loaded
- **THEN** it loads as before, and saving it again names no grid
