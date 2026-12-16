# Spec Delta

## MODIFIED Requirements

### Requirement: Draggable place pin

Right-clicking the map SHALL drop a pin with the details of the place - coordinates, elevation, biome, temperature and seasons, rainfall, growing season; the region and its averages; the landmass or water body; the lake (kind, area, depth, outlet) or the water flow in m³/s; the plate, its motion and uplift. Land or sea, whether it is in a lake, elevation and the region SHALL be read from the detail model at the current zoom's level of detail, so the pin reports what the map shows. In a lake, the elevation SHALL be the lake's water level, with the depth of water at the pin beside it. Dragging the pin SHALL update the details as it moves; the details SHALL follow regenerations and changes of zoom; clicking the map SHALL leave the pin; closing the details or pressing Escape SHALL remove it.

#### Scenario: Dragging the pin

- **WHEN** the pin is dragged elsewhere
- **THEN** the details show the new place

#### Scenario: A pin in a cove only visible close up

- **WHEN** at zoom 14 the pin is dropped in a cove that the detailed coast shows as sea, where the stored world is land
- **THEN** the details say sea, with a depth below 0 m

#### Scenario: The same place at far zoom

- **WHEN** the map is then zoomed out to where the cove is not drawn
- **THEN** the details say land, as the map now shows

#### Scenario: A pin on a lake

- **WHEN** at zoom 12 the pin is dropped inside a lake's detailed outline
- **THEN** the details name the lake, give its water level as the elevation, and give the depth of water there as the water level less the detailed bed, at least 1 m
