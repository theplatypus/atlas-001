## MODIFIED Requirements

### Requirement: Flat map or globe

The map SHALL switch between a flat map and a globe, framing a planet whole rather than fitting its bounds, and refitting only when the world's size or shape changes. Going from a bounded world to a planet, generated or imported, SHALL switch to the globe, and from a planet to a bounded world, to the flat map; between two worlds of the same kind the shape chosen SHALL be kept. The flat map SHALL use the Web Mercator projection and show a planet up to ±85.05 degrees of latitude. The globe SHALL show the whole planet: above 85.05 degrees it SHALL draw the same fields, shapes and rivers, in the same colours and shading as the map beside them. Labels, handles and picking MAY stop at 85.05 degrees.

#### Scenario: A planet on a globe

- **WHEN** a planet is shown on the globe
- **THEN** the whole planet is in view

#### Scenario: Generating a planet

- **WHEN** a planet is generated while a bounded world, or none, is on the map
- **THEN** the map switches to the globe

#### Scenario: A planet kept flat

- **WHEN** the flat map is chosen for a planet and another planet is generated
- **THEN** the map stays flat

#### Scenario: The poles on the globe

- **WHEN** the globe is turned so that a pole faces the viewer, on the relief map and on the biome map
- **THEN** the cap above 85.05 degrees shows the planet's own colours, coast, sea ice and rivers, with no visible edge at 85.05 degrees and no streaks towards the pole

#### Scenario: The flat map stops at its limit

- **WHEN** a planet is shown on the flat map
- **THEN** the map shows latitudes up to ±85.05 degrees, and nothing above them
