# Spec Delta

## ADDED Requirements

### Requirement: Reaches meet only at nodes

The stored lines of two reaches SHALL NOT cross, touch or share a stretch anywhere but at a node they share, and no reach's line SHALL cross or touch itself. Two rivers MAY end at the same place in the sea or a lake, and one MAY end where a lake's outflow starts.

Where a river's line meets a bigger river's, it SHALL end there, at a confluence on the bigger river, even where flow routing joined them farther down or not at all. Nothing SHALL be drawn of the smaller river below that confluence. Rivers that join in the last cell before the sea or a lake SHALL meet at a junction, from which one reach runs to the mouth.

A confluence's elevation SHALL be no higher than any node that flows into it and no lower than the node it flows into. A reach's discharge SHALL include every river that joins it above its downstream end.

#### Scenario: No crossings

- **WHEN** the regions `bench-1` and `zoom-detail` and the continents `bench-1`, `bench-2` and `bench-3` are generated
- **THEN** no two stored reaches cross, touch or share a stretch away from a node they share, and none meets itself

#### Scenario: No crossings on a planet

- **WHEN** the `bench-1` planet is generated
- **THEN** the same holds, across the antimeridian too

#### Scenario: Two rivers down one valley

- **WHEN** two rivers run down the same skeleton valley
- **THEN** they are one river from the place where their lines first meet, which is a junction

#### Scenario: Rivers joining at the shore

- **WHEN** two rivers drain into the same last cell before the sea or a lake
- **THEN** they meet at a junction, and the mouth has a single inflow

#### Scenario: Moved confluences stay downhill

- **WHEN** any reach is followed from its upstream node to its downstream node
- **THEN** the recorded elevation does not rise

## MODIFIED Requirements

### Requirement: Deltas

A river reaching the sea with at least the "delta catchment" (default 12 square degrees; 0 builds none) over ground no higher than 120 m at the apex SHALL split up to 6 cells inland into its own channel plus up to three side branches ending where they meet the sea. Side branches SHALL peel off the channel as it is drawn, to either side of it. Where several rivers join in the last cell before the sea, only the one carrying the most water SHALL build a delta. A side branch finding no sea within reach, or no way there clear of other rivers, SHALL be dropped, and a river with no branch left SHALL get no delta.

#### Scenario: Branches reach the sea

- **WHEN** a world with big lowland rivers is generated
- **THEN** each delta apex has at least two outflows, all distributaries, each running down to a sea mouth, whether or not a smaller river joins it on the way

#### Scenario: Branches keep clear of rivers

- **WHEN** the `bench-1` and `bench-3` continents are generated
- **THEN** no side branch meets its own channel or any other river but at the apex, and no two deltas share a mouth

### Requirement: Smooth, meandering lines

River lines SHALL be smoothed along whole stems - reaches joined through each confluence along the biggest inflow, the cell staircase straightened to within half a cell, corner-cut, and cut back into reaches where the nodes land on the curve - so rivers do not kink at confluences. Where a reach runs down a relief skeleton valley, its line SHALL instead be that valley's inner channel, from where it enters the valley to where it leaves or joins a bigger river, with no meander added. Elsewhere, meanders SHALL scale with the river's size and advance unevenly, and SHALL swing no more than 0.4 of the distance to the nearest other river. Lines SHALL be simplified and rounded for storage.

#### Scenario: Bigger rivers meander more

- **WHEN** sinuosity with and without meanders is compared on rivers outside the skeleton domain
- **THEN** larger rivers gain more than small streams, and no stream runs dead straight

#### Scenario: Mountain rivers keep to their valley floor

- **WHEN** a river reach inside the skeleton domain that runs down a skeleton valley is sampled along its line
- **THEN** every point lies within the valley's floor half-width of the valley's curve

#### Scenario: Rivers leave the mountains without a jump

- **WHEN** a river runs from a skeleton valley onto the plains
- **THEN** its line is continuous where it leaves the valley, with no segment longer than a stored cell
