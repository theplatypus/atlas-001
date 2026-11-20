# Spec Delta

## ADDED Requirements

### Requirement: Glaciers deepen valleys and dig basins

After the rivers' erosion, the height stage SHALL let ice gather on ground above the snowline - about 600 m at the poles, rising with the cosine of latitude to 5200 m at the equator - and flow down the valleys the water takes, melting below the snowline. Where ice flows, the valley floor SHALL be lowered, the more the more ice runs through it, whatever its slope, so ice MAY lower a floor below the point its valley leaves, leaving basins behind where the glacier ended. "Glaciation" SHALL set how much ice carves; at 0 the elevation SHALL be exactly what it is without glaciers, and a world saved without the parameter SHALL be treated as 0. Glaciers SHALL only lower land, SHALL leave every land cell above sea level, SHALL leave the sea floor unchanged, SHALL NOT move the coast, SHALL leave ground below 200 m as it is, and together with the rivers' erosion SHALL wear the highest peaks down by at most a tenth of the maximum elevation. No field SHALL be saved for them beyond the stored elevation. A glacial trough's broad floor is narrower than a stored cell, so its shape is drawn by close-zoom detail.

#### Scenario: Glaciers only wear land down

- **WHEN** a world is generated with glaciation on and again with glaciation at 0
- **THEN** every land cell is at most as high with glaciation as without, still above sea level, and every sea cell is the same in both

#### Scenario: No glaciation is the rivers' terrain

- **WHEN** glaciation is 0, or a world saved before the parameter existed is regenerated
- **THEN** the elevation is identical to the terrain the rivers' erosion leaves

#### Scenario: No ice below the snowline

- **WHEN** a range rises nowhere above the snowline
- **THEN** glaciation leaves it exactly as it was

#### Scenario: Valleys deepened where ice ran

- **WHEN** valley cells draining 5 or more cells whose floor lies above the snowline are compared with and without glaciation
- **THEN** their floors are lowered by a median of at least 200 m

#### Scenario: Lakes in and below glaciated ranges

- **WHEN** a world whose ranges rise above the snowline is generated with glaciation on and at 0
- **THEN** it has more lakes with glaciation, in basins the ice dug, as the great lakes at the foot of glaciated ranges lie

#### Scenario: Plains and summits are kept

- **WHEN** a world is glaciated
- **THEN** no cell below 200 m changes, and its highest peak is at most a tenth of the maximum elevation lower than with neither erosion nor glaciation
