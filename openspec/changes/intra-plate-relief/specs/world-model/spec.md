# Spec Delta

## MODIFIED Requirements

### Requirement: Size presets scale detail with the world

The world SHALL offer three size presets - region, continent and planet - and SHALL derive default detail (grid resolution, control point count, plate count, hotspot count) from the extent so that detail density stays constant across sizes, within caps that keep a planet's fields bounded.

#### Scenario: A planet gets more regions, not bigger ones

- **WHEN** a planet and a region are created with default parameters
- **THEN** the planet has proportionally more control points and grid cells, so cell size and region density are about the same in both

#### Scenario: A planet gets more hotspots

- **WHEN** a planet, a continent and a region are created with default parameters
- **THEN** the planet has more hotspots than the continent, and the continent more than the region, which has at least one
