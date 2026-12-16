## ADDED Requirements

### Requirement: Tectonics continuous over the sphere

On a planet, plates SHALL be grown over regions that may contain a pole, plate boundaries SHALL be found between any two adjacent regions wherever they lie, and the uplift field SHALL be smoothed and spread over its belt width with distances measured on the sphere, so a boundary crossing a pole, the antimeridian or an edge between faces of the planet's grid gives one continuous belt.

#### Scenario: A belt over the pole

- **WHEN** a collision boundary runs within 3 degrees of a pole
- **THEN** the uplift along it is continuous through the pole, with no cell on the boundary more than 20% below the mean uplift of the boundary's other cells

#### Scenario: Belt width on the ground

- **WHEN** the uplift field's belt width is measured across boundaries at the equator and at 75 degrees of latitude
- **THEN** the two widths in kilometres are within 15% of each other
