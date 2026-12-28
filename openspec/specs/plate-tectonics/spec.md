# plate-tectonics Specification

## Purpose

Defines tectonic plates grown from the regions, their motion as rotations on the sphere, and what forms where they meet: the boundaries and the uplift field that the terrain raises mountains from.

## Requirements

### Requirement: Plates grown from regions

The plates stage SHALL group regions into a number of plates (by default derived from the world's size: about 6 for a region, 15 for a planet), grown outwards from spread seed regions across the adjacency graph at differing paces, with crossing a coast made costlier by "coast affinity". Each plate SHALL be continental or oceanic and SHALL carry a rotation about an Euler pole giving a speed of 2 to 10 cm/yr. Each region SHALL record its plate.

#### Scenario: Every region belongs to one plate

- **WHEN** plates are generated
- **THEN** every region has exactly one plate, and the plate count matches the parameter

### Requirement: Plate motion

A plate's velocity at any point SHALL follow from its rotation, as east and north components in cm/yr. A plate's motion SHALL be editable by speed and heading.

#### Scenario: Editing a plate's motion

- **WHEN** a plate's motion is set to a speed and heading
- **THEN** its velocity at its centroid has that speed and heading, and the plate is marked as edited

### Requirement: Plate boundaries by kind

The tectonics stage SHALL find each boundary between two plates from the regions' shared borders, classify it as convergent, divergent or transform from the plates' relative motion, and output the boundaries as a graph and as lines by kind.

#### Scenario: Boundaries are classified

- **WHEN** tectonics runs
- **THEN** every plate boundary has a kind among convergent, divergent and transform, and a geometry

### Requirement: Uplift field

The tectonics stage SHALL produce an uplift field, roughly -1 to 1, positive in collision ranges, coastal ranges over subduction, island arcs and mid-ocean ridges, negative in trenches and rifts, zero away from boundaries, depending on the closing rate and the crust on each side, smoothed along each boundary and spread over a belt width.

#### Scenario: Plates change the relief

- **WHEN** plate motion changes
- **THEN** the uplift field and the terrain built on it change

### Requirement: Arc volcanoes

The tectonics stage SHALL output an arc relief field, from 0 to 1, at the uplift field's resolution. Along each stretch of plate boundary where two oceanic regions converge, it SHALL raise separate volcanoes on the side of the plate that does not sink (the less dense one), set back from the boundary by about the distance at which the uplift field raises its arc. The volcanoes SHALL be spaced irregularly along the boundary, far enough apart that the relief halfway between two neighbours is below half the higher of them, and each SHALL be taller the faster the plates close there. A volcano's relief SHALL lie only on its own plate. The field SHALL be zero on every boundary where either side is continental, where the plates do not converge, on the sinking side, and away from boundaries. It SHALL depend only on the world's seed, the regions, the land mask, the plates and their motions as edited, and the belt width.

#### Scenario: Arcs stand behind ocean-ocean trenches

- **WHEN** two oceanic plates converge
- **THEN** the arc relief is above 0 on the side that does not sink, within a belt width of the boundary, and 0 on the side that sinks

#### Scenario: No arc where a continent meets the boundary

- **WHEN** a plate boundary has continental crust on either side
- **THEN** the arc relief along it is 0

#### Scenario: Separate volcanoes, not a wall

- **WHEN** the arc relief is sampled along a long stretch of an ocean-ocean convergent boundary
- **THEN** it has separate peaks, and halfway between two neighbouring peaks it is below half the higher of them

#### Scenario: Faster closing, taller volcanoes

- **WHEN** the plates either side of an ocean-ocean convergent boundary are set to close twice as fast, keeping their headings
- **THEN** the peaks of the arc relief along it are higher on average

#### Scenario: Editing a plate moves its arcs

- **WHEN** a plate's motion is edited so that an ocean-ocean boundary stops converging
- **THEN** the arc relief along that boundary becomes 0

### Requirement: Tectonics continuous over the sphere

On a planet, plates SHALL be grown over regions that may contain a pole, plate boundaries SHALL be found between any two adjacent regions wherever they lie, and the uplift field SHALL be smoothed and spread over its belt width with distances measured on the sphere, so a boundary crossing a pole, the antimeridian or an edge between faces of the planet's grid gives one continuous belt.

#### Scenario: A belt over the pole

- **WHEN** a collision boundary runs within 3 degrees of a pole
- **THEN** the uplift along it is continuous through the pole, with no cell on the boundary more than 20% below the mean uplift of the boundary's other cells

#### Scenario: Belt width on the ground

- **WHEN** the uplift field's belt width is measured across boundaries at the equator and at 75 degrees of latitude
- **THEN** the two widths in kilometres are within 15% of each other
