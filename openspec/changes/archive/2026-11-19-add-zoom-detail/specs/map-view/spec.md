## ADDED Requirements

### Requirement: Relief drawn from elevation tiles

The relief map SHALL be drawn from tiles of elevation - stored elevation at far zoom, detailed elevation at close zoom - coloured by height with the same elevation colours as before and hillshaded as before, with "Shade the relief" turning the shading on and off. Neighbouring tiles SHALL show no seam in colour or shading, and nothing SHALL be drawn outside a bounded world. Other field maps (temperature, moisture, growing season, tectonic uplift) SHALL be drawn as before.

#### Scenario: The relief sharpens as one zooms

- **WHEN** the relief map is zoomed from level 6 to level 14
- **THEN** the colours and shading show finer relief at each step, with no blocky cells

#### Scenario: Shading can be turned off

- **WHEN** "Shade the relief" is unchecked on the relief map
- **THEN** the relief keeps its colours and loses its shading

#### Scenario: No seams between tiles

- **WHEN** the relief map is drawn from many tiles
- **THEN** the colour and shading of a pixel do not depend on which tile it falls in
