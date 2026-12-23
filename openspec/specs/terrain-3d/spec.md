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
