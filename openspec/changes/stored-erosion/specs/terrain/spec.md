# Spec Delta

## ADDED Requirements

### Requirement: Rivers carve the stored elevation

The height stage SHALL erode the elevation it generates by the water that drains it: each land cell SHALL be worn down the more the more ground drains through it and the steeper it falls towards where its water goes, so valleys cut back into ranges and branch. "Erosion" SHALL set how much the land is worn; at 0 the elevation SHALL be exactly what it is without erosion, and a world saved without the parameter SHALL be treated as 0. Erosion SHALL only lower land, SHALL leave every land cell above sea level, SHALL leave the sea floor unchanged, and SHALL NOT move the coast. The eroded elevation SHALL replace the stored elevation, with no other field saved for it, and region elevation statistics SHALL be taken from it.

#### Scenario: Erosion only wears land down

- **WHEN** a world is generated with erosion on and again with erosion at 0
- **THEN** every land cell is at most as high with erosion as without, still above sea level, and every sea cell is the same in both

#### Scenario: No erosion is today's terrain

- **WHEN** erosion is 0, or a world saved before the parameter existed is regenerated
- **THEN** the elevation is identical to the terrain without erosion

#### Scenario: Valleys are cut where water gathers

- **WHEN** the lowering erosion causes on mountainous ground is compared between cells draining at least 50 cells and cells draining only themselves
- **THEN** the median lowering of the cells draining many is at least three times that of the cells draining only themselves

#### Scenario: Rivers run in valleys

- **WHEN** the flow stage's river cells of 20 or more draining cells are examined on ground above 1000 m, comparing each with the ground two cells away on either side across its flow direction
- **THEN** at least 80% of them lie lower than the ground on both sides, and more of them than without erosion

#### Scenario: Plains stay plains

- **WHEN** a lowland plain below 200 m, away from ranges, is eroded
- **THEN** no cell of it is lowered by more than 30 m

#### Scenario: Nothing more is saved

- **WHEN** a world generated with erosion is saved
- **THEN** its document holds the same fields as without erosion

## MODIFIED Requirements

### Requirement: Mountains from tectonics only

Mountains SHALL rise only where the uplift field is positive, highest at the core of the hardest collisions, where they reach "max elevation" (default 7000 m), which SHALL also be a ceiling. Erosion SHALL wear the highest peaks down by at most a tenth of it. "Tectonic influence" SHALL set how much the plates decide; at 0 there SHALL be no mountains. Rifts SHALL sink the ground without taking it below sea level.

#### Scenario: No plates, no mountains

- **WHEN** tectonic influence is 0
- **THEN** no land rises above the upland relief plus micro-relief

#### Scenario: The highest peaks survive erosion

- **WHEN** a world whose highest peak reaches the maximum elevation without erosion is generated with erosion on
- **THEN** its highest peak is within 10% of the maximum elevation, and never above it
