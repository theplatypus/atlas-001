## MODIFIED Requirements

### Requirement: Detailed elevation agrees with the coast

Detailed elevation SHALL be the stored elevation, smoothly interpolated, plus further octaves of the terrain's noise, each weighing less than half the one before so that the slope they add converges as levels are added. The added relief SHALL be larger on rough ground than on plains, SHALL lean towards rounded ridges on rough ground, and SHALL be bounded at any point by a quarter of the elevation range among the stored cell's neighbours plus 20 m, that bound varying smoothly without creases along stored cell lines. Past level 0, detailed elevation SHALL be carved along the world's stored river lines into valleys that are wider and deeper the higher the river's stream order - V-shaped for small streams, flat-floored for large rivers - with the added relief calmed on valley floors. Carving SHALL fade in over the first levels of detail and SHALL never take the ground below 30% of its uncarved height. Elevation SHALL be at least 1 m wherever the detailed land/sea function says land and below 0 wherever it says sea, at the same level. At level 0 it SHALL equal the stored elevation at stored cell centres, except at the few coastal cells where locking it to the coast raises it to 1 m or lowers it below 0.

#### Scenario: No land below the sea

- **WHEN** elevation and land/sea are sampled together at any level
- **THEN** every land sample is at least 1 m high and every sea sample is below 0

#### Scenario: Plains stay plains

- **WHEN** detail is added over a coastal plain and over a mountain range
- **THEN** the added relief over the plain is much smaller than over the range

#### Scenario: Finer levels add less slope

- **WHEN** the mean slope of what each level adds over the level before is measured from level 2 to level 10
- **THEN** each level adds less slope than the level before it

#### Scenario: Rivers run in valleys

- **WHEN** elevation is sampled across a stored river of stream order 2 or more at level 4 or deeper
- **THEN** the ground at the river line is lower than the ground a valley's width away on either side

#### Scenario: Valleys cut but do not drown

- **WHEN** a valley is carved through low ground near the coast
- **THEN** no carved land sample falls below 30% of its uncarved height, nor below 1 m

#### Scenario: No valley at the stored scale

- **WHEN** elevation is sampled at level 0
- **THEN** it is the same as without river carving
