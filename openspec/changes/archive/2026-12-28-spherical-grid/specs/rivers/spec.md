## ADDED Requirements

### Requirement: Rivers continuous on the sphere

On a planet, a river SHALL run across a pole, the antimeridian or an edge between faces of the planet's grid as one continuous line, with no gap and no jump in longitude larger than the distance between its points, and its length SHALL be measured along great circles. No river mouth SHALL record the edge of the world as what it flows into.

#### Scenario: A river over a face edge

- **WHEN** a planet's rivers are extracted
- **THEN** every reach whose cells lie on two faces is one line whose consecutive points are never more than two cell widths apart on the ground

#### Scenario: No mouth at the edge of a planet

- **WHEN** a planet's rivers are extracted
- **THEN** every mouth flows into the sea or a lake

### Requirement: Rivers join and end on the ground's own measure

On a planet, the distances within which rivers meet, share a confluence or fork into a delta SHALL be measured on the ground, the same in every direction and at every latitude, and rivers SHALL meet only at nodes across the antimeridian, the poles and the edges between faces of the planet's grid.

#### Scenario: No crossings near a pole

- **WHEN** a planet with land over a pole is generated
- **THEN** above 75 degrees of latitude no two rivers cross or touch except at a node

#### Scenario: A delta at high latitude

- **WHEN** a river builds a delta above 65 degrees of latitude
- **THEN** its branches leave the channel by angles on the ground between the smallest and largest found on deltas below 45 degrees, to within 20%
