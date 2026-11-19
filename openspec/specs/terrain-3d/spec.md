# terrain-3d Specification

## Purpose

Lets the world be seen in the round: the map raised into 3D terrain by its detailed elevation, tilted and turned, with water kept flat and everything else draped over it.

## Requirements

### Requirement: 3D relief raises the map

"3D relief" SHALL be off by default. While it is on, the map SHALL be raised by the world's detailed elevation:

- at each zoom, the same level of detail the relief map draws there;
- times the chosen exaggeration;
- on the flat map and on the globe alike.

Every map (relief, biomes, temperature, moisture, growing season, tectonic uplift, blank) and every overlay (coast, contours, rivers, lakes, sea ice, regions, plate boundaries, handles, pin and ruler) SHALL be drawn on the raised ground. Neighbouring tiles of raised ground SHALL meet without gaps or steps. Outside a bounded world nothing SHALL be raised. 3D relief SHALL be a display setting like flat map or globe: generating a world, importing one, or opening and closing a pipeline stage SHALL leave it as it is.

#### Scenario: Off by default

- **WHEN** the editor opens
- **THEN** the map is flat, seen from straight above

#### Scenario: Mountains stand up

- **WHEN** 3D relief is turned on over a mountain range
- **THEN** the range is raised above the plains around it, and the relief colours and overlays lie on it

#### Scenario: Any map drapes over the terrain

- **WHEN** 3D relief is on and the temperature map is chosen
- **THEN** the temperature colours are drawn on the same raised ground

#### Scenario: It survives a new world

- **WHEN** 3D relief is on and a new world is generated
- **THEN** the new world is shown in 3D relief

#### Scenario: No seams in the ground

- **WHEN** raised ground is drawn from many tiles at close zoom
- **THEN** the height of a point does not depend on which tile it falls in

### Requirement: Water lies flat

In 3D relief, the sea SHALL lie flat at sea level, while its colours still show its depth. Each lake SHALL lie flat at its stored water level over its whole outline, salt flats included. Land SHALL be raised to its detailed elevation, at least 1 m above the sea.

#### Scenario: A flat sea

- **WHEN** 3D relief is on over a coast
- **THEN** the sea is flat at sea level, and the land rises from the shore

#### Scenario: A lake on a slope

- **WHEN** 3D relief is on over a lake whose ground slopes from one shore to the other
- **THEN** the lake's surface is level, at the lake's water level, from shore to shore

### Requirement: Exaggeration

While 3D relief is on, an exaggeration control SHALL set how much heights are stretched, from 1× to 5× in steps of 0.5, starting at 1.5×. A new value SHALL apply at once, with no change to what the map draws on the ground.

#### Scenario: Stretching the heights

- **WHEN** the exaggeration is raised from 1.5× to 3×
- **THEN** every point stands twice as high above sea level as before

### Requirement: Camera follows the choice

Turning 3D relief on SHALL tilt the camera to show the relief, unless it is already tilted. While 3D relief is on, the map SHALL be tiltable and rotatable by mouse, touch and the navigation buttons, which SHALL then show a compass and how far the map is tilted. Turning 3D relief off SHALL return the camera to straight above with north up, and while it is off the map SHALL be neither tiltable nor rotatable.

#### Scenario: Turning it on

- **WHEN** 3D relief is turned on on a map seen from straight above
- **THEN** the camera tilts so that the ground is seen at an angle

#### Scenario: Turning it off

- **WHEN** 3D relief is turned off on a tilted and rotated map
- **THEN** the map is seen from straight above with north up, and cannot be tilted until 3D relief is turned on again
