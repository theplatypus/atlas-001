# Spec Delta

## MODIFIED Requirements

### Requirement: Region land overrides shape the mask

Overriding a region's land state SHALL set the region's land state and stamp that region's own polygon into the land mask, on the elevation's grid, including for regions the stage itself would force to sea. The plates and tectonics SHALL treat a region overridden to land as continental crust and one overridden to sea as oceanic crust. The override SHALL reach the elevation only through the stages after the land mask regenerating around the stamped coast: it SHALL NOT write the elevation field directly.

#### Scenario: Overriding an edge region

- **WHEN** a region on the frame of a bounded world, made sea by closed edges, is set to land by hand
- **THEN** it becomes land and the mask holds land on the frame

#### Scenario: An override makes continental crust

- **WHEN** a sea region is set to land by hand and the world regenerates
- **THEN** the plates and tectonics treat it as continental crust, the mask holds land over its polygon except where a continental island's strait keeps sea, and every such land cell is above 0 m in the regenerated elevation

#### Scenario: An override sinks land

- **WHEN** a land region is set to sea by hand and the world regenerates
- **THEN** the plates and tectonics treat it as oceanic crust, the mask holds sea over its polygon, and every cell of its polygon is at or below 0 m in the regenerated elevation except island cells and delta lobes
