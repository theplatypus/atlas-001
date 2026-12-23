# Spec Delta

## MODIFIED Requirements

### Requirement: Deltas

A river reaching the sea with at least the "delta catchment" (default 12 square degrees; 0 builds none) over ground no higher than 120 m at the apex SHALL split up to 6 cells inland into its own channel plus up to three side branches ending where they meet the sea. Side branches SHALL peel off the channel as it is drawn, to either side of it. Where several rivers join in the last cell before the sea, only the one carrying the most water SHALL build a delta. A side branch finding no sea within reach, or no way there clear of other rivers, SHALL be dropped, and a river with no branch left SHALL get no delta.

Where a river runs out over a delta lobe the height stage built, it SHALL build its delta on the lobe, whatever its catchment, unless "delta catchment" is 0. The apex SHALL then lie where the river enters the lobe, at most one cell from the land mask's coast, and every branch SHALL end on the lobe's own shore. The rules above SHALL hold there too: one river to a mouth, and branches clear of other rivers. A river with no branch left SHALL cross the lobe as a single channel.

#### Scenario: Branches reach the sea

- **WHEN** a world with big lowland rivers is generated
- **THEN** each delta apex has at least two outflows, all distributaries, each running down to a sea mouth, whether or not a smaller river joins it on the way

#### Scenario: Branches keep clear of rivers

- **WHEN** the `bench-1` and `bench-3` continents are generated
- **THEN** no side branch meets its own channel or any other river but at the apex, and no two deltas share a mouth

#### Scenario: Branches cross the lobe

- **WHEN** the `bench-1`, `bench-2` and `bench-3` continents are generated with deposition at 1
- **THEN** at least one river splits on a lobe, and every delta on a lobe has its apex within one cell of the land mask's coast and every branch ending at sea beside a lobe cell

#### Scenario: No deltas on lobes at 0

- **WHEN** a world with delta lobes is generated with "delta catchment" at 0
- **THEN** no river splits, and each river that reaches a lobe crosses it to the lobe's shore

### Requirement: Rivers from discharge

A cell SHALL carry a river when its discharge reaches the "min catchment" (default 1.2 square degrees of reference runoff, converted to cells for the grid) and it is land outside any lake. A river SHALL start no earlier than the flow stage's channel area, so every river cell sends all its water to a single neighbour. Network nodes SHALL be placed where the network changes shape, and the runs between them SHALL be edges carrying length (great-circle), drop, slope, accumulation, discharge, Strahler order and cell count.

#### Scenario: Rivers never run uphill

- **WHEN** rivers are extracted
- **THEN** every reach ends no higher on the filled surface than it starts

#### Scenario: Discharge never falls along a river without loss

- **WHEN** rivers are extracted with climate influence 0 and "Diffuse flow" at 1
- **THEN** along every reach, discharge never falls from one cell to the next
