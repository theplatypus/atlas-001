# graph-inspector Specification

## Purpose

Defines the inspector that reads the world as graphs: the selected region, control point, plate or river, its attributes and neighbours, and actions on it.

## Requirements

### Requirement: World summary

The inspector SHALL show counts of region nodes and edges, control points, geometries and manual edits, and, on the river graph, of river nodes, segments, sources, confluences, mouths, dry ends, deltas, lakes and the highest stream order.

#### Scenario: River counts

- **WHEN** the river graph is shown
- **THEN** the number of lakes and dry ends is reported

### Requirement: Region inspection

Selecting a region SHALL show its id, degree and neighbours, elevation statistics, climate and biome. Clicking a neighbour SHALL select it on the map. The region SHALL offer to set it to land or to ocean.

#### Scenario: Selection works from the graph side

- **WHEN** a neighbour is clicked in the inspector
- **THEN** that region becomes selected on the map

### Requirement: Control point inspection

Selecting a control point SHALL show it and offer to lock or unlock it and to remove it.

#### Scenario: Removing a point

- **WHEN** "Remove point" is used
- **THEN** the point and its region are gone after regeneration and the edit is logged

### Requirement: Plate inspection

Selecting a plate SHALL show its id and motion, and accept a speed and heading to set as its motion.

#### Scenario: Setting motion from the inspector

- **WHEN** a speed of 12 cm/yr and a heading are entered and applied
- **THEN** the plate's motion is set and the consequences regenerate

### Requirement: River inspection

Selecting a river reach SHALL show its id, order and attributes, highlight its whole path to where it ends, and let the user walk upstream and downstream; selecting a river node SHALL show its kind and attributes.

#### Scenario: The path to the sea

- **WHEN** a river reach is clicked
- **THEN** every reach downstream of it is highlighted and listed

### Requirement: Hotspot inspection

Selecting a hotspot SHALL show its id, its position, the plate it lies under, whether it lies under land or sea and, at sea, whether it rises into an island, its track's length in kilometres and its number of volcanoes, and SHALL offer to remove it.

#### Scenario: Inspecting a hotspot

- **WHEN** a hotspot is clicked with hotspot handles shown
- **THEN** the inspector shows its id, plate, land or sea, track length and volcano count

#### Scenario: Removing a hotspot

- **WHEN** "Remove hotspot" is used
- **THEN** the hotspot, its track and its relief are gone after regeneration and the edit is logged

### Requirement: Valley and ridge inspection

Selecting a valley SHALL show its id, its order, its length in kilometres, the area it drains, the bed elevation at its mouth and at its head, whether ice ran in it, and the valley it joins. It SHALL highlight the valley and offer to remove it, with every valley upstream of it. Selecting a ridge SHALL show its id, its length and its highest and lowest crest elevations.

#### Scenario: Inspecting a valley

- **WHEN** a valley is clicked with relief skeleton handles shown
- **THEN** the inspector shows its id, order, length, area drained, mouth and head elevations and the valley it joins, and the valley is highlighted

#### Scenario: Removing a valley

- **WHEN** "Remove valley" is used
- **THEN** the valley and its tributaries are gone after regeneration, the ground there stands at the height of the high ground around it, and the edit is logged
