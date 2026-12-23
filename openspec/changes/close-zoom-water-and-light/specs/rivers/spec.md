# Spec Delta

## MODIFIED Requirements

### Requirement: Ends drawn where water meets water

A mouth into the sea SHALL lie on the coast as drawn; a mouth into a lake and a lake's outflow SHALL start and end inside the lake. Every reach SHALL start and end exactly on its nodes.

Past the stored scale, river lines SHALL meet the detailed water of the level drawn:

- a river into the sea SHALL end where the detailed land potential crosses zero. It SHALL be cut where it first reaches the detailed sea, or lengthened until it reaches it, by at most one stored cell, along its last segment, or turned aside from it as little as it takes. A reach the detailed sea covers whole SHALL NOT be drawn, and the reach above it SHALL end on the shore in its place;
- a river into a lake SHALL end on the lake's detailed shore, and a lake's outflow SHALL start on it, cut or lengthened in the same way.

#### Scenario: Mouths on the coast

- **WHEN** sea mouths are checked against the coast field
- **THEN** each lies at sea or within a tenth of a cell of it

#### Scenario: Mouths on the detailed shore

- **WHEN** every river reaching the sea is drawn at level 8
- **THEN** every point of its line but the last is on land at level 8, and the last lies within a tenth of a lattice step of the detailed shore drawn in the same tile

#### Scenario: Rivers meet the detailed lake shore

- **WHEN** every river into a lake, and every lake outflow, is drawn at level 6
- **THEN** each ends or starts within a tenth of a lattice step of the lake's detailed shore, and no other point of it lies inside the lake
