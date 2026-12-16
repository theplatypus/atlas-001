## ADDED Requirements

### Requirement: Rivers continuous on the sphere

On a planet, a river SHALL run across a pole, the antimeridian or an edge between faces of the planet's grid as one continuous line, with no gap and no jump in longitude larger than the distance between its points, and its length SHALL be measured along great circles. No river mouth SHALL record the edge of the world as what it flows into.

#### Scenario: A river over a face edge

- **WHEN** a planet's rivers are extracted
- **THEN** every reach whose cells lie on two faces is one line whose consecutive points are never more than two cell widths apart on the ground

#### Scenario: No mouth at the edge of a planet

- **WHEN** a planet's rivers are extracted
- **THEN** every mouth flows into the sea or a lake
