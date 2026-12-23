# Spec Delta

## ADDED Requirements

### Requirement: Sediment fills the lowlands

After the skeleton's mountains are in place, the height stage SHALL let sediment settle on the stored grid. The sediment SHALL be the rock the skeleton removed, its target height less the stored elevation over each cell of its domain, times "Deposition" (0 to 3, default 1 for a new world) and a delivery share. It SHALL be carried down the stored grid's drainage, which in the skeleton's domain follows the skeleton's valleys as flow routing does, weighted by the preliminary runoff where there is one, and SHALL settle where the slope is too low for the water to carry it, building a graded surface. Deposition SHALL only raise the ground. A closed basin SHALL never be filled above its spill point. No sea cell other than a delta lobe SHALL change. The total sediment settled on land and in delta lobes SHALL never exceed the sediment supplied, and the rest SHALL leave through the river mouths. The height stage SHALL output the thickness of sediment on each cell. With "Deposition" at 0, the elevation SHALL be exactly as without the setting.

#### Scenario: Fans at the mountain front

- **WHEN** a world with collision belts is generated with deposition at 1
- **THEN** at least 40% of the skeleton's trunk valleys that drain at least 50 stored cells, were cut by 100 m or more on average, and run on over at least 6 cells of land beyond the mountains, have a fan: where the trunk leaves the mountains, or on the next cell down, the sediment is thicker than 5 cells further downstream, and thicker than on the plain 3 cells to either side across its path

#### Scenario: Basins fill

- **WHEN** a world with closed basins is generated with deposition at 1
- **THEN** each basin is filled to its spill point or keeps all the sediment that reaches it, and no basin's ground rises above its spill point

#### Scenario: Sediment is accounted for

- **WHEN** a world is generated with deposition at 1
- **THEN** the sediment settled on land, plus that in delta lobes, plus that leaving through the mouths, equals the sediment supplied to within 1%

#### Scenario: Sediment follows the rivers' valleys

- **WHEN** the stored cells crossed by a skeleton valley draining at least 20 stored cells are followed down the drainage sediment takes
- **THEN** at least 90% of them lead to a cell that the same valley or its parent crosses

#### Scenario: Only raises

- **WHEN** a world is generated with deposition at 1 and at 0
- **THEN** no cell is lower with deposition, and every cell's elevation less its sediment equals its elevation at 0

#### Scenario: Off is today's terrain

- **WHEN** deposition is 0, or a world saved before it existed is regenerated
- **THEN** the elevation is identical, bit for bit, to the one without the setting, and every cell's sediment is 0

### Requirement: Delta lobes

Where drainage carries sediment to the sea, the height stage SHALL try to build a delta lobe with it: sea cells next to its outlet, no deeper than 120 m, SHALL be raised to a few metres above sea level, the shallowest and nearest to the outlet first, until that sediment is used up, out to at most 6 stored cells from the outlet. A lobe SHALL leave at least one sea cell between itself and any island. Where the sediment cannot raise at least two cells, no lobe SHALL be built, the sea floor SHALL stay as it was, and the sediment SHALL count as carried away to the deep sea. The height stage SHALL output where the lobes are. The lobe cells SHALL be land for every stage after the height because they stand above the sea, with no separate rule for them, and the regions, their land state and the land mask SHALL be unchanged by them. With "Deposition" at 0, no lobe SHALL be built.

#### Scenario: Big rivers build land

- **WHEN** a continent with big lowland rivers is generated with deposition at 1
- **THEN** at least one river reaches the sea across a lobe of at least two cells, every lobe cell is within 6 cells of the land mask's coast, every lobe cell stands above sea level, and none is one of the eight neighbours of an island cell

#### Scenario: Lobes use only what reached the sea

- **WHEN** a world with delta lobes is generated
- **THEN** each lobe's volume above the former sea floor is at most the sediment its drainage carried to the sea

#### Scenario: Deep water stops a lobe

- **WHEN** a big river reaches a coast where every sea cell within 6 cells is deeper than 120 m
- **THEN** no lobe is built there

#### Scenario: A delta lobe is land downstream

- **WHEN** a world has delta lobes
- **THEN** each lobe lies inside the coastline drawn for its land, has a biome other than ocean, and any river that reaches it ends at the lobe's shore, not at the former coast

#### Scenario: Lobes leave the regions alone

- **WHEN** a world is generated with deposition at 1 and at 0
- **THEN** every region has the same land state and the land mask is identical

## MODIFIED Requirements

### Requirement: Land above the sea, sea below it

The height stage SHALL produce an elevation field in metres at the world's resolution, on the same grid as the land mask, within the maximum elevation. The ocean basins SHALL lie within the maximum depth; trenches SHALL be free to go below it, by at most "trench depth". Every land cell of the land mask SHALL be above sea level (0 m). Every other cell SHALL be at or below sea level, except the islands the height raises out of the sea and the delta lobes sediment builds. This elevation SHALL be what decides land and sea for every stage after the height.

#### Scenario: Limits are respected

- **WHEN** a world is generated
- **THEN** no elevation exceeds the maximum elevation, and no depth exceeds the maximum depth except in a trench, where it exceeds it by at most the trench depth

#### Scenario: The plan is kept

- **WHEN** a world is generated, with "Volcanic islands" on and off and "Coastal islands" at 0 and at 1
- **THEN** every land mask cell is above 0 m, and every cell above 0 m is a land mask cell, an island cell or a cell of a delta lobe

### Requirement: Stored mountains from the skeleton

Inside the relief skeleton's domain, the stored elevation SHALL be the skeleton's elevation averaged over each stored cell, not sampled at its centre, so valleys narrower than a cell lower it in proportion to the ground they cover. Outside the domain the stored elevation SHALL be the upland noise, micro-relief and plate rules alone. The two SHALL meet without a step. The height stage SHALL NOT erode the stored elevation itself; it SHALL only add sediment to it. Every land cell SHALL stay above sea level, the sea floor SHALL be unaffected by the skeleton, and the coast SHALL NOT move, except where a delta lobe builds land. Region elevation statistics SHALL be taken from the stored elevation.

#### Scenario: Land stays land

- **WHEN** a world with a skeleton is generated
- **THEN** every land cell is above sea level, every sea cell outside a delta lobe is as it is without a skeleton, and the coast is unchanged outside delta lobes

#### Scenario: Rivers run in valleys

- **WHEN** the skeleton's valleys draining 20 or more stored cells are sampled with the elevation function the stored grid averages, at their anchors on ground above 1000 m, and compared with the ground a floor's half-width and a wall's width away on either side across the curve
- **THEN** at least 80% of the anchors lie lower than the ground on both sides

#### Scenario: Plains stay plains

- **WHEN** a lowland plain below 200 m, away from ranges, is generated with and without a skeleton elsewhere in the world
- **THEN** no cell of it, less its sediment, changes by more than 30 m

#### Scenario: No seam at the foot of a range

- **WHEN** the stored elevation less its sediment is compared across the edge of the skeleton domain
- **THEN** no step between neighbouring cells there is larger than the largest step between neighbouring cells within two cells of the edge on the plains side, plus a tenth of the local relief
