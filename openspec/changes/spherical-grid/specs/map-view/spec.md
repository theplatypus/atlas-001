## MODIFIED Requirements

### Requirement: Flat map or globe

The map SHALL switch between a flat map and a globe, framing a planet whole rather than fitting its bounds, and refitting only when the world's size or shape changes. The flat map SHALL use the Web Mercator projection and show a planet up to ±85.05 degrees of latitude. The globe SHALL show the whole planet, its polar caps above 85.05 degrees included, drawn from the same fields and in the same colours and shading as the map beside them, with no visible edge at 85.05 degrees.

#### Scenario: A planet on a globe

- **WHEN** a planet is shown on the globe
- **THEN** the whole planet is in view

#### Scenario: The poles on the globe

- **WHEN** the globe is turned so that the north pole faces the viewer on the relief map
- **THEN** the cap above 85.05 degrees shows the planet's relief colours and shading, matching the ring just below 85.05 degrees with no visible edge

#### Scenario: The flat map stops at the Mercator limit

- **WHEN** a planet is shown on the flat map
- **THEN** the map shows latitudes up to ±85.05 degrees, and nothing above them
