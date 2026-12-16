# Spec Delta

## MODIFIED Requirements

### Requirement: Deltas

A river reaching the sea with at least the "delta catchment" (default 12 square degrees; 0 builds none) over ground no higher than 120 m at the apex SHALL split up to 6 cells inland into its own channel plus up to three side branches fanning out and ending where they meet the sea. A side branch finding no sea within reach SHALL be dropped, and a river with no branch left SHALL get no delta. Where the height stage built a delta lobe at the river's mouth, the apex SHALL instead lie on the lobe's landward edge, at most one cell from the land mask's coast, and every branch SHALL end on the lobe's own shore, whatever the river's catchment.

#### Scenario: Branches reach the sea

- **WHEN** a world with big lowland rivers is generated
- **THEN** each delta apex has at least two outflows, all distributaries, each ending at a sea mouth

#### Scenario: Branches cross the lobe

- **WHEN** a world with delta lobes is generated
- **THEN** every lobe has a delta whose apex lies within one cell of the land mask's coast, and every branch of it ends at a sea cell next to a lobe cell

### Requirement: Rivers from discharge

A cell SHALL carry a river when its discharge reaches the "min catchment" (default 1.2 square degrees of reference runoff, converted to cells for the grid) and it is land outside any lake. A river SHALL start no earlier than the flow stage's channel area, so every river cell sends all its water to a single neighbour. Network nodes SHALL be placed where the network changes shape, and the runs between them SHALL be edges carrying length (great-circle), drop, slope, accumulation, discharge, Strahler order and cell count.

#### Scenario: Rivers never run uphill

- **WHEN** rivers are extracted
- **THEN** every reach ends no higher on the filled surface than it starts

#### Scenario: Discharge never falls along a river without loss

- **WHEN** rivers are extracted with climate influence 0 and "Diffuse flow" at 1
- **THEN** along every reach, discharge never falls from one cell to the next
