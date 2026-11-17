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
