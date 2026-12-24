## ADDED Requirements

### Requirement: The skeleton covers the whole planet

On a planet, the relief skeleton's points, its domain and its elevation function SHALL cover the whole sphere, poles included. Point spacing SHALL be measured on the ground, so it does not shrink towards the poles, and a valley or ridge SHALL run across a pole, the antimeridian or an edge between faces of the planet's grid without a break.

#### Scenario: Spacing does not shrink near the poles

- **WHEN** a planet's skeleton is generated over a mountain belt that reaches 85 degrees of latitude
- **THEN** the median spacing between neighbouring skeleton points above 75 degrees is within 20% of the median spacing in the same belt below 45 degrees

#### Scenario: A valley across a face edge

- **WHEN** a skeleton valley crosses an edge between two faces of a planet's grid
- **THEN** its bed elevation at the crossing differs by less than 1 m between the two faces, and its curve has no gap

### Requirement: The preliminary climate covers the whole planet

On a planet, the preliminary climate SHALL cover the whole sphere, from the same model as the climate stage's, with no seam at the antimeridian, at the poles or between faces of the planet's grid, so that snowlines and rain-driven erosion do not change across them.

#### Scenario: Snowline across a face's edge

- **WHEN** the height at which the ice balance crosses zero is compared on either side of an edge between two faces, over ground of the same height
- **THEN** it differs by no more than between points as far apart within a face
