# terrain-3d Specification

## Purpose

Lets the world be seen in the round: the map raised into 3D terrain by its detailed elevation, tilted and turned, with water kept flat and everything else draped over it.

## Requirements

### Requirement: 3D relief raises the map

"3D relief" SHALL be off by default. While it is on, the map SHALL be raised by the world's detailed elevation:

- at each zoom, the same level of detail the relief map draws there;
- times the exaggeration for the current zoom;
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

While 3D relief is on, heights SHALL be stretched by an exaggeration set by the zoom alone, with no control to set it: strongest when a whole world is in view, easing off as the map zooms in, and true to scale (1x) up close, never more than 10x nor less than 1x. It SHALL stay as it is while the camera moves, so a zoom, pan, tilt or turn over raised ground runs as smoothly as over fixed ground. Once the camera comes to rest, it SHALL ease to the zoom's value within about half a second, without steps, with the camera's centre, zoom, pitch and bearing kept and no change to what the map draws on the ground or tile rebuilt for it.

#### Scenario: Ranges stand out from afar

- **WHEN** 3D relief is on and the whole of a region is in view
- **THEN** heights are stretched at least 3 times

#### Scenario: True scale up close

- **WHEN** 3D relief is on at zoom 12 or closer
- **THEN** heights are at true scale, stretched exactly 1 time

#### Scenario: Zooming eases the stretch smoothly

- **WHEN** the map zooms in step by step from a whole region to zoom 12 with 3D relief on, coming to rest at each step
- **THEN** the exaggeration never rises, and changes by less than a fifth from one step of a quarter zoom level to the next

#### Scenario: A tilted map zooms steadily

- **WHEN** 3D relief is on, the map is tilted, and the wheel zooms it in over a range
- **THEN** the exaggeration does not change while the camera moves and the zoom never goes back; once at rest, the exaggeration eases to the zoom's value with the camera's centre, zoom, pitch and bearing unchanged

#### Scenario: Stretching the heights

- **WHEN** 3D relief is on and the map zooms from one level to another
- **THEN** at each zoom every point stands as high above sea level as its elevation times that zoom's exaggeration

#### Scenario: No control to set

- **WHEN** the layers menu is open with 3D relief on
- **THEN** no exaggeration control is offered

### Requirement: Camera follows the choice

Turning 3D relief on SHALL tilt the camera to show the relief, unless it is already tilted. While 3D relief is on, the map SHALL be tiltable and rotatable by mouse, touch and the navigation buttons, which SHALL then show a compass and how far the map is tilted. Turning 3D relief off SHALL return the camera to straight above with north up, and while it is off the map SHALL be neither tiltable nor rotatable.

#### Scenario: Turning it on

- **WHEN** 3D relief is turned on on a map seen from straight above
- **THEN** the camera tilts so that the ground is seen at an angle

#### Scenario: Turning it off

- **WHEN** 3D relief is turned off on a tilted and rotated map
- **THEN** the map is seen from straight above with north up, and cannot be tilted until 3D relief is turned on again
