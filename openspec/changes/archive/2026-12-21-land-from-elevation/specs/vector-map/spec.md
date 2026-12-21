# Spec Delta

## MODIFIED Requirements

### Requirement: Coastline

The coastline stage SHALL trace land and water as polygons and the shoreline as lines from the continuous land potential and the islands of every origin. It SHALL agree cell for cell with the land as the elevation gives it (above 0 m), tile the world exactly once, never draw the edge of the world as coast, and join landmasses split by the antimeridian.

#### Scenario: Land and water tile the world

- **WHEN** the coastline is traced
- **THEN** land and water polygons cover the world once with no gaps or overlaps

#### Scenario: Islands have shores

- **WHEN** the coastline is traced for a world with hotspot, arc and coastal islands
- **THEN** each island is a land polygon of its own, surrounded by water, with a shoreline around it

#### Scenario: The coast follows the elevation

- **WHEN** the coastline is traced
- **THEN** every elevation cell centre above 0 m lies inside a land polygon, and every other cell centre lies inside a water polygon
