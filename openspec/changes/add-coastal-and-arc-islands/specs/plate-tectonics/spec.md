## ADDED Requirements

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
