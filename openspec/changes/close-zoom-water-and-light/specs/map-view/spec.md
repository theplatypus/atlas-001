# Spec Delta

## MODIFIED Requirements

### Requirement: Relief drawn from elevation tiles

The relief map SHALL be drawn from tiles of elevation - stored elevation at far zoom, detailed elevation at close zoom - coloured and hillshaded cartographically. Below 1,200 m the colours SHALL be the elevation colours as before. Above that, ground SHALL turn to bare rock tones where the warmest month at the detailed elevation is cool enough to be above the treeline, and snow SHALL lie only where the warmest month stays below freezing at the detailed elevation - the world's stored summer temperature corrected by the lapse rate for the difference between detailed and stored elevation, or a latitude-based snowline when the world has no climate - and only on slopes gentle enough to hold it, steep faces staying rock, with no hard edge between snow and rock. The hillshading SHALL take slope in metres of rise per metre of ground, with a vertical exaggeration that decreases as one zooms in and is no more than 20× at any zoom, exaggerated slopes compressed so that the steepest stay short of vertical, light from several weighted directions around the north-west, and gentle darkening of steep slopes. Flat ground SHALL keep its unshaded colour exactly, slopes turned away from the main light SHALL stay readable rather than black, and steep slopes facing the light SHALL stay about as bright as flat ground. Inside a lake - its stored outline at far zoom, its detailed outline past the stored scale - the relief SHALL keep the colour of the lake bed, as the sea keeps the colour of its depth, and SHALL NOT be shaded. In 3D relief this shading SHALL give way to the light that follows the view (see `terrain-3d`). "Shade the relief" SHALL turn the shading on and off. Neighbouring tiles SHALL show no seam in colour or shading, and nothing SHALL be drawn outside a bounded world. Other field maps (temperature, moisture, growing season, tectonic uplift) SHALL be drawn as before.

#### Scenario: The relief sharpens as one zooms

- **WHEN** the relief map is zoomed from level 6 to level 14
- **THEN** the colours and shading show finer relief at each step, with no blocky cells

#### Scenario: Shading can be turned off

- **WHEN** "Shade the relief" is unchecked on the relief map
- **THEN** the relief keeps its colours and loses its shading

#### Scenario: No seams between tiles

- **WHEN** the relief map is drawn from many tiles
- **THEN** the colour and shading of a pixel do not depend on which tile it falls in

#### Scenario: Flat ground keeps its colour

- **WHEN** shaded relief is drawn over flat land
- **THEN** each pixel has exactly its unshaded colour

#### Scenario: Lakes are not shaded

- **WHEN** shaded relief is drawn over a lake whose bed slopes, at far zoom and at level 6
- **THEN** each pixel inside the lake has exactly the unshaded colour of its bed

#### Scenario: Lowland colours are unchanged

- **WHEN** relief is drawn on ground below 1,200 m
- **THEN** its unshaded colour is the elevation colour it had before this change

#### Scenario: Snow follows the climate

- **WHEN** two summits of the same height are drawn, one where the warmest month at that height stays below freezing and one where it does not
- **THEN** the first is snow-covered on its gentle slopes and the second is bare rock

#### Scenario: Steep faces stay rock

- **WHEN** a slope steeper than about 40 degrees lies above the snowline
- **THEN** it is drawn in rock tones, not snow

#### Scenario: Exaggeration eases off up close

- **WHEN** the same gentle or moderate slope (up to a 5% grade) is shaded at zoom 7 and at zoom 13
- **THEN** it is shaded less strongly at zoom 13: less contrast between it facing the light and facing away

#### Scenario: Sunlit mountainsides are not dulled

- **WHEN** a steep slope faces the main light, at any zoom
- **THEN** it is at least nine tenths as bright as flat ground

#### Scenario: Slopes away from the light stay readable

- **WHEN** a steep slope faces south-east, away from the main light
- **THEN** it is darker than flat ground but keeps a visible share of its colour
