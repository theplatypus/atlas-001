# zoom-detail Specification

## Purpose

Lets the world be looked at closer than it is stored: deterministic, never-serialized refinement of land and sea, elevation and region borders by level of detail, consistent with the stored world and between layers.

## Requirements

### Requirement: Detail is computed, never stored

Detail beyond the stored world SHALL be a deterministic function of the world (its seed, parameters, stored fields and geometries), the position and the level of detail. It SHALL NOT be written into the world or its saved document, and the same world, position and level SHALL always give the same value, on any thread and in any map tile.

#### Scenario: Nothing new is saved

- **WHEN** a world is explored at close zoom and then exported
- **THEN** the exported document is identical to one exported without zooming

#### Scenario: Same answer everywhere

- **WHEN** detailed elevation is asked for at one position and level on the main thread and in the tile worker
- **THEN** both return the same value

### Requirement: Level of detail follows zoom

The level of detail SHALL be 0 at zooms where a stored grid cell spans at most 8 screen pixels, where the map SHALL be drawn exactly from the stored world, and SHALL increase by one per zoom level beyond. No detail SHALL be added beyond zoom 18. The threshold SHALL follow the world's cell size, so it is the same for every world size and resolution in pixels per cell.

#### Scenario: Far zoom is unchanged

- **WHEN** the whole world is in view
- **THEN** coast, relief and borders are drawn from the stored world as before this change

#### Scenario: Detail stops at zoom 18

- **WHEN** the map is zoomed from 18 to 20
- **THEN** the shapes are magnified and no new detail appears

### Requirement: Detailed land and sea

Land and sea at a level of detail SHALL come from the stored land potential, smoothly interpolated, plus further octaves of the coast's own detail noise, each half the amplitude of the one before. At level 0, every stored cell centre SHALL be land or sea exactly as in the stored land mask. At any level, the detailed coast SHALL lie within one stored cell of the stored coast.

#### Scenario: Level 0 agrees with the stored mask

- **WHEN** land and sea are evaluated at level 0 at every stored cell centre
- **THEN** they match the stored land mask everywhere

#### Scenario: The coast grows finer, not elsewhere

- **WHEN** the coast is traced at levels 0, 4 and 8 over the same stretch
- **THEN** each finer coast has more length and smaller features, and every point of it lies within one stored cell of the stored coast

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

### Requirement: Detailed region borders

A region border at a level of detail SHALL be its stored line with further, finer wiggles keyed by the pair of regions it separates, each level smaller than the one before, starting and ending at the stored border's ends. Both neighbouring regions SHALL see exactly the same detailed border, and no detailed border SHALL cross itself or another at any level. At level 0 it SHALL be the stored border.

#### Scenario: Neighbours share their detailed border

- **WHEN** the detailed borders of two adjacent regions are compared at level 6
- **THEN** their shared run is identical

#### Scenario: No crossings when zoomed in

- **WHEN** every border is detailed at the deepest level at border noise 1 and curvature 0.9
- **THEN** no region outline has crossing segments
