# Spec Delta

## ADDED Requirements

### Requirement: Detailed rivers

At level 0 a river reach SHALL be its stored line. At each finer level it SHALL be its stored line, smoothed through the stored vertices, plus finer meanders keyed by the reach, each level's smaller than the one before. Each level's meanders SHALL fade in over about two levels. A detailed reach SHALL start and end on its nodes, except at a mouth into the sea or a lake, which moves to the detailed shore (see "Ends drawn where water meets water" in `rivers`).

- **Bounds.** A detailed reach SHALL stay within a quarter of its valley's half-width of its stored line. No detailed reach SHALL cross another reach, or itself, except where reaches meet at a node or where their stored lines already cross or touch.
- **Skeleton valleys.** Where a reach runs down a relief skeleton valley, its line SHALL be its stored line at every level. The added detail SHALL fade out over at most one stored cell before such a stretch, so the line stays continuous.
- **Valleys.** Outside the skeleton domain, valleys SHALL be carved along the detailed line of the same level the relief is taken at, not along the stored line. Each valley SHALL have a narrow inner channel along that line, deep enough that the line is the lowest ground across the valley floor.
- **Saved data.** Detailed rivers SHALL be computed, never stored.

#### Scenario: Level 0 is the stored line

- **WHEN** a reach is detailed at level 0
- **THEN** its points are exactly its stored line's

#### Scenario: No corners up close

- **WHEN** a reach outside the skeleton domain is detailed at level 6
- **THEN** no two consecutive segments of it turn by more than 30 degrees, except where its stored line folds back on itself or runs beside another river with no room to round the bend, and it passes within a tenth of a stored cell of every stored vertex

#### Scenario: Reaches keep to their nodes

- **WHEN** every reach is detailed at levels 3, 6 and 9
- **THEN** each starts and ends exactly on its nodes, except at sea and lake mouths and lake outflows

#### Scenario: Neighbouring tiles see the same river

- **WHEN** the same reach is detailed at level 8 for two adjacent tiles
- **THEN** the two lines are identical where both tiles show them

#### Scenario: No crossings

- **WHEN** every reach of a continent is detailed at level 9
- **THEN** no two reaches cross, and no reach crosses itself, that do not already cross or touch in the stored lines

#### Scenario: Mountain rivers stay on their channel

- **WHEN** a reach that runs down a skeleton valley is detailed at level 6
- **THEN** every point of it that lies on the stretch down the valley is a point of its stored line

#### Scenario: The river is the valley's lowest ground

- **WHEN** elevation is sampled at level 6 across a river outside the skeleton domain, on 20 cross-sections along it, each sampled every tenth of the valley's half-width
- **THEN** on at least 19 of them the sample on the river line is the lowest within the valley floor

#### Scenario: The valley follows the detailed river

- **WHEN** elevation is sampled at level 6 along a river's stored line where its detailed line has moved away from it by more than half a floor half-width
- **THEN** the ground on the detailed line is lower than the ground on the stored line

### Requirement: Detailed lakes

At level 0, each stored cell centre SHALL be in a lake exactly as in the stored lake field. At each finer level a lake's shore SHALL be the stored lake cells, smoothly interpolated, plus finer octaves of shore noise, each half the size of the one before. The detailed shore SHALL lie within one stored cell of the stored outline. A lake SHALL never cover ground that the detailed land/sea function calls sea at the same level.

Detailed elevation SHALL agree with each lake at the same level:

- inside it, at least 1 m below its water level;
- outside it and on land, at least 1 m above its water level within 200 m of its detailed shore.

So a lake's detailed shore is where the detailed elevation crosses its water level. Detailed lakes SHALL be computed, never stored.

#### Scenario: Level 0 agrees with the stored lakes

- **WHEN** lakes are evaluated at level 0 at every stored cell centre
- **THEN** each is in the lake the stored lake field gives, or in none where it gives none

#### Scenario: The shore grows finer near the stored one

- **WHEN** a lake's shore is traced at levels 2, 5 and 8
- **THEN** each finer shore is longer, and every point of it lies within one stored cell of the stored outline

#### Scenario: No step at the shore

- **WHEN** detailed elevation is sampled at level 6 on a grid of 50 m around a lake
- **THEN** every sample inside the lake is at least 1 m below its level, and every land sample outside it within 200 m of its shore is at least 1 m above it

#### Scenario: Islands stay ground

- **WHEN** a lake with an island in its stored outline is evaluated at level 4
- **THEN** the island's stored cell centres are outside the lake

#### Scenario: Lakes on land only

- **WHEN** lakes and land are sampled together at any level
- **THEN** no sample is both in a lake and at sea

### Requirement: Detailed sea ice

At level 0 sea ice SHALL be as stored. At each finer level, sea ice SHALL be traced from the stored ice cover, smoothly interpolated, cut along the detailed land potential of the same level. It SHALL never cover detailed land, SHALL meet the detailed shore without a gap where it reaches the coast, and its edge against open water SHALL lie within one stored cell of the stored edge. Detailed sea ice SHALL be computed, never stored.

#### Scenario: No ice on a detailed headland

- **WHEN** sea ice is traced at level 8 along an icy coast
- **THEN** no point of the ice lies on land at level 8

#### Scenario: Ice meets the shore

- **WHEN** sea ice reaches the coast at level 8
- **THEN** its edge along the coast lies within a tenth of a lattice step of the detailed shore drawn in the same tile

#### Scenario: The ice edge stays near the stored one

- **WHEN** sea ice is traced at levels 3 and 8
- **THEN** every point of its edge against open water lies within one stored cell of the stored sea-ice edge
