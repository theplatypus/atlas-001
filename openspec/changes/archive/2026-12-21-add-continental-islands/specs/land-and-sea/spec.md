## ADDED Requirements

### Requirement: Continental islands

The land mask stage SHALL find candidate groups of one to three connected land regions at the end of a landmass: groups whose border with the rest of their landmass is at most a third of their outline, on a landmass of more than three regions that, without them, is still in one piece and holds more regions than they do. Candidates SHALL NOT overlap, and SHALL be chosen from the regions, their land states and the world's seed alone.

"Continental islands" (from 0 to 1, default 0.5) SHALL set the share of candidates that are cut off. Each candidate SHALL be cut when a number drawn for it from the seed is below that share, so raising the share only adds cuts. A cut SHALL open a strait of sea along the border between the group and the rest of its landmass, "Strait width" wide (in world units, default 1.2, and never less than two mask cells), whose shores are bent and roughened like the rest of the coast. In the mask, no land cell of a cut group SHALL be joined to the rest of its landmass through land cells, counting diagonal neighbours. Every region of a cut group SHALL keep its land state, and so SHALL its neighbours. A land override stamped on a region SHALL narrow a strait at most, never close it. When "Region influence" is 0 the coast comes from the noise alone, and no group SHALL be cut.

#### Scenario: None at zero

- **WHEN** "Continental islands" is 0
- **THEN** no group is cut, and the land mask is identical to the mask drawn without continental islands

#### Scenario: Every candidate at one

- **WHEN** "Continental islands" is 1
- **THEN** every candidate group is cut off from the rest of its landmass

#### Scenario: Raising the share adds islands

- **WHEN** "Continental islands" is raised from 0.3 to 0.6 on the same world
- **THEN** every group cut at 0.3 is also cut at 0.6, and at least as many groups are cut

#### Scenario: An island across a strait

- **WHEN** a group is cut
- **THEN** its regions are still land, the mask holds sea between it and the rest of its landmass along their whole shared border, and no path of land cells, diagonals included, joins the two

#### Scenario: Only the ends of landmasses

- **WHEN** a group is cut
- **THEN** its border with the rest of its landmass is at most a third of its outline, and the rest of its landmass is in one piece and holds more regions than it does

#### Scenario: A small landmass keeps its ends

- **WHEN** a landmass holds three land regions or fewer
- **THEN** no group of it is a candidate

#### Scenario: An override narrows a strait

- **WHEN** a cut island's regions are made land by hand
- **THEN** no path of land cells, diagonals included, joins the island to the rest of its landmass

#### Scenario: No islands without region influence

- **WHEN** "Region influence" is 0
- **THEN** no group is cut, whatever "Continental islands" is

#### Scenario: Strait width in world units

- **WHEN** the same world is drawn at mask resolutions 512 and 1024 with "Strait width" well above two cells at both
- **THEN** the median width of each strait differs between the two by less than one cell of the coarser mask

#### Scenario: The same cuts from the same seed

- **WHEN** a world is generated twice from the same seed, parameters and edits
- **THEN** the same groups are cut and the land mask is identical

## MODIFIED Requirements

### Requirement: Land decided by region

The land mask stage SHALL classify each region as land or sea by sampling a continent field (fractal noise, less a bias towards the world's edges on a bounded world, or an even bias on a planet that leaves about a third of it land) at the region's site against the sea level. The mask SHALL be drawn from those decisions and from the straits that cut continental islands off, so the number and position of control points shape the continents.

#### Scenario: Control points change the land

- **WHEN** the number of control points changes
- **THEN** the land mask changes

#### Scenario: Dragging a point moves the coast

- **WHEN** a control point near the coast is dragged
- **THEN** the coast moves

#### Scenario: Straits do not change region land states

- **WHEN** a world is generated with "Continental islands" at 0 and at 1
- **THEN** every region has the same land state in both
