# Spec Delta

## MODIFIED Requirements

### Requirement: Water lies flat

In 3D relief, the sea SHALL lie flat at sea level, while its colours still show its depth. Each lake SHALL lie flat at its stored water level over its whole outline, salt flats included: at far zoom its stored outline, past the stored scale its detailed outline at the level of detail drawn. Land SHALL be raised to its detailed elevation, at least 1 m above the sea, and at least 1 m above a lake's level within 200 m of its shore, so no ground beside a lake lies below its water.

#### Scenario: A flat sea

- **WHEN** 3D relief is on over a coast
- **THEN** the sea is flat at sea level, and the land rises from the shore

#### Scenario: A lake on a slope

- **WHEN** 3D relief is on over a lake whose ground slopes from one shore to the other
- **THEN** the lake's surface is level, at the lake's water level, from shore to shore

#### Scenario: No step at a lake shore

- **WHEN** 3D relief is on at zoom 11 over a lake, and the raised ground is read every 50 m along lines crossing its shore
- **THEN** the water is at the lake's level up to the detailed shore drawn by the lake layer, and the ground beyond it within 200 m is higher than the water

## ADDED Requirements

### Requirement: Light follows the view

While 3D relief is on, the shading of every map SHALL be lit from the top-left of the screen, whatever the map's bearing, with light from several weighted directions as on the flat map, and SHALL leave the sea and lakes unshaded. Turning or tilting the map SHALL NOT rebuild any tile, nor request any but those of ground newly in view. Turning 3D relief off SHALL bring back the flat map's own shading, lit from the north-west.

#### Scenario: A turned map is lit from the top-left

- **WHEN** 3D relief is on over a range and the map is turned to a bearing of 90 degrees
- **THEN** slopes facing north-east, towards the top-left of the screen, are lighter than flat ground, and slopes facing south-west are darker

#### Scenario: Turning builds nothing

- **WHEN** 3D relief is on and the map is turned through 360 degrees twice, without zooming or panning
- **THEN** no relief, elevation or vector tile is built during the second turn

#### Scenario: Back to the flat map's shading

- **WHEN** 3D relief is turned off
- **THEN** the relief is shaded as on the flat map, lit from the north-west
