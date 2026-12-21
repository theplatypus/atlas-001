# land-and-sea Specification

## Purpose

Defines how land and sea are decided: region by region from a continent field, drawn as a mask whose coast is bent and roughened so it is organic, with the frame of bounded worlds kept at sea.

## Requirements

### Requirement: Land decided by region

The land mask stage SHALL classify each region as land or sea by sampling a continent field (fractal noise, less a bias towards the world's edges on a bounded world, or an even bias on a planet that leaves about a third of it land) at the region's site against the sea level. The mask SHALL be drawn from those decisions, so the number and position of control points shape the continents.

#### Scenario: Control points change the land

- **WHEN** the number of control points changes
- **THEN** the land mask changes

#### Scenario: Dragging a point moves the coast

- **WHEN** a control point near the coast is dragged
- **THEN** the coast moves

### Requirement: Organic coast

The coast SHALL follow region borders to the degree set by "region influence" (default 0.85; 0 reproduces the plain noise coast), with borders bent into headlands and inlets and small capes and bays added by "coast roughness" (default 0.5). The stage SHALL also produce the continuous potential the mask thresholds and the region index of each cell as the coast was drawn.

#### Scenario: Noise-only coast

- **WHEN** region influence is 0
- **THEN** the mask is the continent noise thresholded at sea level

### Requirement: Closed edges

On a bounded world with "closed edges" on (the default), every region holding a cell on the frame of the grid, and any clip margin outside the regions, SHALL be sea, so each continent ends on a coast of its own instead of being cut by the frame. The option SHALL have no effect on a planet. A manual override SHALL still make such a region land.

#### Scenario: No land on the frame

- **WHEN** a bounded world is generated with closed edges on
- **THEN** no land cell lies on the outermost rows or columns of the mask

#### Scenario: Open edges cut land

- **WHEN** closed edges is turned off
- **THEN** land may reach the frame

### Requirement: Region land state

Each region SHALL record whether it is land and whether that was overridden by hand.

#### Scenario: Every region classified

- **WHEN** the land mask runs
- **THEN** every region has a land or sea state

### Requirement: Islands join the land

Every stage after the height SHALL treat a cell as land where the land mask says land or the height stage marks an island, whatever its origin (hotspot, arc or coastal), and as sea otherwise. This SHALL include the coastline, flow routing, climate, lakes and discharge, rivers, biomes and the biome map. The regions, their land state and the land mask SHALL be unchanged by islands: an island lies in a sea region, and a region's land override never removes an island.

#### Scenario: An island is land downstream

- **WHEN** a world has hotspot, arc and coastal islands
- **THEN** each island has a coastline, a biome other than ocean, a climate computed as land, and any river on it ends at its own shore

#### Scenario: Regions stay as they were

- **WHEN** a world is generated with "Volcanic islands" on and off, and with "Coastal islands" at 0 and at 1
- **THEN** every region has the same land state and the land mask is identical
