# Spec Delta

## MODIFIED Requirements

### Requirement: Views follow the pipeline stage

Opening a stage in the pipeline SHALL switch the map to what that stage is about, as changes from the default view:

- control points and regions with borders and control point handles;
- the regions in debug colours;
- land and sea;
- plates with boundaries and motion arrows;
- the uplift field;
- for the hotspots stage and the intra-plate stage, hotspots, their tracks and sutures over the relief, with plate boundaries, motion arrows and hotspot handles;
- for the relief skeleton stage, the relief with hillshade and relief skeleton handles, without contours;
- the relief without water;
- temperature;
- moisture with rivers and lakes;
- rivers with node handles and the river inspector;
- biomes.

Moving between stages SHALL keep the view from before the first was opened, and closing the stage SHALL restore it.

#### Scenario: Opening and closing a stage

- **WHEN** the plates stage is opened, then the rivers stage, then the rivers stage is closed
- **THEN** the map first shows plates and their arrows, then river node handles, then returns to the view from before the plates stage was opened

#### Scenario: Opening the intra-plate stage

- **WHEN** the hotspots stage or the intra-plate stage is opened
- **THEN** the map shows the relief with hotspots, their tracks and sutures, plate boundaries and motion arrows, with hotspot handles, without rivers, lakes or contours

#### Scenario: Opening the relief skeleton stage

- **WHEN** the relief skeleton stage is opened
- **THEN** the map shows the relief with hillshade and the ridges and valleys with their handles, without contours
