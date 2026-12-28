# land-and-sea Specification

## Purpose

Defines how land and sea are decided: region by region from a continent field, drawn as a mask whose coast is bent and roughened so it is organic, with the frame of bounded worlds kept at sea.

## Requirements

### Requirement: Land decided by region

The land mask stage SHALL classify each region as land or sea by sampling a continent field (fractal noise, less a bias towards the world's edges on a bounded world, or an even bias on a planet that leaves about a third of it land) at the region's site against the sea level. The mask SHALL be drawn from those decisions and from the straits that cut continental islands off, so the number and position of control points shape the continents.

#### Scenario: Control points change the land

- **WHEN** the number of control points changes
- **THEN** the land mask changes

#### Scenario: Dragging a point moves the coast

- **WHEN** a control point near the coast is dragged
- **THEN** the coast moves

#### Scenario: Straits do not change region land states

- **WHEN** a world is generated with "Continental islands" at 0 and at 1
- **THEN** every region has the same land state in both

### Requirement: Organic coast

The coast SHALL follow region borders to the degree set by "region influence" (default 0.85; 0 reproduces the plain noise coast), with borders bent into headlands and inlets and small capes and bays added by "coast roughness" (default 0.5). The stage SHALL also produce the continuous potential the mask thresholds and the region index of each cell as the coast was drawn.

#### Scenario: Noise-only coast

- **WHEN** region influence is 0
- **THEN** the mask is the continent noise thresholded at sea level

### Requirement: Closed edges

On a bounded world with "closed edges" on (the default), every region holding a cell on the frame of the grid, and any clip margin outside the regions, SHALL be sea, so each continent ends on a coast of its own instead of being cut by the frame. The option SHALL have no effect on a planet. A manual override SHALL still make such a region land.

With closed edges and the height stage's "Keep land off edges" (on by default for a new world) both on, no land SHALL reach the frame at all: within 0.6 of the spacing between regions from it, the land mask's potential and the relief that raises hotspot, arc and coastal islands SHALL be sunk, the more the nearer the frame, and below any land entirely on it. A headland bent across the regions on the frame then ends short of it, and an island there ends on a round shore of its own or stays below the sea. Land and islands farther in SHALL be unchanged by the sinking. The potential SHALL NOT be sunk when "Region influence" is 0, where the coast is the noise's alone. With either switch off, a headland or a volcanic island MAY be cut by the frame. A world saved without "Keep land off edges" SHALL treat it as off, and regenerate the land and islands it had.

#### Scenario: No land on the frame

- **WHEN** a bounded world is generated with closed edges and "Keep land off edges" on
- **THEN** no land cell lies on the outermost rows or columns of the mask, whatever the coast roughness

#### Scenario: No island on the frame

- **WHEN** a bounded world whose volcanoes stand at its edge is generated with closed edges and "Keep land off edges" on
- **THEN** no island cell lies on the outermost rows or columns of the elevation, and with either off some do

#### Scenario: A world saved before land was kept off the edges

- **WHEN** a world saved, whole or as a recipe, without "Keep land off edges" is loaded and regenerated
- **THEN** the switch is off, and its land mask, elevation and islands are identical to those it was saved with

#### Scenario: Open edges cut land

- **WHEN** closed edges is turned off
- **THEN** land may reach the frame

### Requirement: Region land state

Each region SHALL record whether it is land and whether that was overridden by hand.

#### Scenario: Every region classified

- **WHEN** the land mask runs
- **THEN** every region has a land or sea state

### Requirement: Continental islands

The land mask stage SHALL find candidate groups of one to three connected land regions at the end of a landmass: groups whose border with the rest of their landmass is at most a third of their outline, on a landmass of more than three regions that, without them, is still in one piece and holds more regions than they do. Candidates SHALL NOT overlap, and SHALL be chosen from the regions, their land states and the world's seed alone.

"Continental islands" (from 0 to 1, default 0.5) SHALL set the share of candidates that are cut off. Each candidate SHALL be cut when a number drawn for it from the seed is below that share, so raising the share only adds cuts. A cut SHALL open a strait of sea along the border between the group and the rest of its landmass, "Strait width" wide (in world units, default 1.2, and never less than two mask cells), whose shores are bent and roughened like the rest of the coast. In the mask, no land cell of a cut group SHALL be joined to the rest of its landmass through land cells, counting diagonal neighbours. Every region of a cut group SHALL keep its land state, and so SHALL its neighbours. A land override stamped on a region SHALL narrow a strait at most, never close it. When "Region influence" is 0 the coast comes from the noise alone, and no group SHALL be cut.

#### Scenario: None at zero

- **WHEN** "Continental islands" is 0
- **THEN** no group is cut, and the land mask is identical to the mask drawn without continental islands

#### Scenario: Every candidate at one

- **WHEN** "Continental islands" is 1
- **THEN** every candidate group is cut off from the rest of its landmass

#### Scenario: Raising the share adds islands

- **WHEN** "Continental islands" is raised from 0.3 to 0.6 on the same world
- **THEN** every group cut at 0.3 is also cut at 0.6, and at least as many groups are cut

#### Scenario: An island across a strait

- **WHEN** a group is cut
- **THEN** its regions are still land, the mask holds sea between it and the rest of its landmass along their whole shared border, and no path of land cells, diagonals included, joins the two

#### Scenario: Only the ends of landmasses

- **WHEN** a group is cut
- **THEN** its border with the rest of its landmass is at most a third of its outline, and the rest of its landmass is in one piece and holds more regions than it does

#### Scenario: A small landmass keeps its ends

- **WHEN** a landmass holds three land regions or fewer
- **THEN** no group of it is a candidate

#### Scenario: An override narrows a strait

- **WHEN** a cut island's regions are made land by hand
- **THEN** no path of land cells, diagonals included, joins the island to the rest of its landmass

#### Scenario: No islands without region influence

- **WHEN** "Region influence" is 0
- **THEN** no group is cut, whatever "Continental islands" is

#### Scenario: Strait width in world units

- **WHEN** the same world is drawn at mask resolutions 512 and 1024 with "Strait width" well above two cells at both
- **THEN** the median width of each strait differs between the two by less than one cell of the coarser mask

#### Scenario: The same cuts from the same seed

- **WHEN** a world is generated twice from the same seed, parameters and edits
- **THEN** the same groups are cut and the land mask is identical

### Requirement: Land is ground above the sea

Every stage after the height SHALL treat a cell as land where its elevation is above sea level (0 m), and as sea otherwise. This SHALL include the coastline, flow routing, climate, lakes and discharge, rivers, biomes, the biome map and close-zoom detail. Islands of every origin (hotspot, arc or coastal) SHALL be land because the height raises them above the sea, with no separate rule for them. No stage after the height SHALL read the land mask to decide land or sea. The regions, their land state and the land mask SHALL be unchanged by islands: an island lies in a sea region, and a region's land override never removes an island.

#### Scenario: An island is land downstream

- **WHEN** a world has hotspot, arc and coastal islands
- **THEN** each island has a coastline, a biome other than ocean, a climate computed as land, and any river on it ends at its own shore

#### Scenario: Land is exactly the ground above the sea

- **WHEN** the stages after the height run on a default region, continent and planet world, with "Volcanic islands" on and off and "Coastal islands" at 0 and at 1
- **THEN** every cell the flow, climate, lakes, rivers and biomes treat as land has an elevation above 0 m, and every cell they treat as sea has an elevation at or below 0 m

#### Scenario: Regions stay as they were

- **WHEN** a world is generated with "Volcanic islands" on and off, and with "Coastal islands" at 0 and at 1
- **THEN** every region has the same land state and the land mask is identical

### Requirement: The land mask is the plan for the coast

The land mask, the land potential and the region index of each cell SHALL be drawn on the elevation's grid, at the height stage's resolution, so that each mask cell is one elevation cell. The land mask stage SHALL have no resolution of its own: changing the height stage's resolution SHALL regenerate the land mask and every stage after it. The land mask SHALL be read only by the stages up to and including the height, as the coast the land is planned to have. Region land states SHALL be what the plates and tectonics treat as continental crust.

#### Scenario: One grid

- **WHEN** a world is generated at resolution 512
- **THEN** the land mask, the land potential, the region index of each cell and the elevation all have the same width and height

#### Scenario: Changing the resolution redraws the mask

- **WHEN** the height stage's resolution is changed from 256 to 512
- **THEN** the land mask is regenerated at 512, and so is every stage after it

#### Scenario: The mask is land in the elevation

- **WHEN** a world is generated
- **THEN** every land cell of the land mask has an elevation above 0 m

### Requirement: Land and sea reach the poles

On a planet, the land mask, the land potential and the region land states SHALL be decided at the poles as everywhere else, from the continent field sampled on the sphere, with no band of latitude forced to land or sea and no seam at the antimeridian or between faces of the planet's grid.

#### Scenario: A polar continent

- **WHEN** a planet is generated with a seed whose continent field is above sea level at the north pole
- **THEN** the cells within 5 degrees of the north pole are land, and the coast round them is a closed line

#### Scenario: No seam between faces

- **WHEN** the land potential is compared on either side of every edge between two faces of a planet's grid
- **THEN** the difference between neighbouring cells across an edge is no larger than the largest difference between neighbouring cells within a face

### Requirement: Straits and islands of even width on a planet

On a planet, the straits that cut continental islands off, the clearance kept round coastal islands and the smallest island kept SHALL be measured on the ground, the same in every direction and at every latitude, and SHALL work across the poles, the antimeridian and the edges between faces of the planet's grid.

#### Scenario: A strait at high latitude

- **WHEN** a continental island is cut off by a strait above 70 degrees of latitude
- **THEN** the median width of the strait where it runs north-south is within 20% of its median width where it runs east-west

#### Scenario: Islands across a face's edge

- **WHEN** a coastal or volcanic island covers cells on two faces
- **THEN** it is one island, kept or drowned as a whole
