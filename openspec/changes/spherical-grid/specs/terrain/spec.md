## ADDED Requirements

### Requirement: Sediment over the whole planet

On a planet, sediment SHALL be carried, settled and built into delta lobes across the poles, the antimeridian and the edges between faces of the grid like anywhere else, with its volumes measured by each cell's own area and a lobe's reach measured on the ground.

#### Scenario: Sediment is accounted for on a planet

- **WHEN** a planet is generated with "Deposition" at 1
- **THEN** the sediment settled on land, plus that in delta lobes, plus that leaving through the mouths, equals the sediment supplied to within 1%

#### Scenario: No step at a face's edge

- **WHEN** a plain filled with sediment lies across an edge between two faces
- **THEN** the median difference in sediment thickness between neighbouring cells across the edge is at most 1.5 times that between neighbouring cells within 5 cells of it
