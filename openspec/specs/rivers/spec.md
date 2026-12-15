# rivers Specification

## Purpose

Defines the river network as a validated directed graph extracted from the discharge: sources, confluences, mouths, dry ends and deltas, with intermittent reaches and smooth, meandering lines.

## Requirements

### Requirement: Rivers from discharge

A cell SHALL carry a river when its discharge reaches the "min catchment" (default 1.2 square degrees of reference runoff, converted to cells for the grid) and it is land outside any lake. Network nodes SHALL be placed where the network changes shape, and the runs between them SHALL be edges carrying length (great-circle), drop, slope, accumulation, discharge, Strahler order and cell count.

#### Scenario: Rivers never run uphill

- **WHEN** rivers are extracted
- **THEN** every reach ends no higher on the filled surface than it starts

### Requirement: Node kinds

Nodes SHALL be sources, junctions, mouths, sinks or delta apexes. A mouth SHALL record what it flows into - the sea, the edge of the world or a lake - and a sink SHALL be where a river runs out of water on land. A source out of an overflowing lake SHALL record that lake; a closed lake SHALL have no outflow river.

#### Scenario: Only overflowing lakes have outflows

- **WHEN** rivers are extracted around lakes
- **THEN** every source naming a lake names a freshwater lake, and every other node naming a lake is a mouth into it

### Requirement: A valid DAG

The network SHALL be validated before it is returned: directed, acyclic, at most one outflow per node except at a delta, every node with outflow other than mouths and sinks, every path ending at a mouth or a sink. An invalid network SHALL become a stage error.

#### Scenario: Every river ends somewhere

- **WHEN** any node's downstream path is followed
- **THEN** it ends at a mouth or a sink

### Requirement: Ends drawn where water meets water

A mouth into the sea SHALL lie on the coast as drawn; a mouth into a lake and a lake's outflow SHALL start and end inside the lake. Every reach SHALL start and end exactly on its nodes.

#### Scenario: Mouths on the coast

- **WHEN** sea mouths are checked against the coast field
- **THEN** each lies at sea or within a tenth of a cell of it

### Requirement: Intermittent reaches

A reach that ends at a sink, or with less than 85% of the most discharge it carried, SHALL be marked intermittent.

#### Scenario: Reaches into sinks are intermittent

- **WHEN** a reach ends at a sink
- **THEN** it is intermittent

### Requirement: Deltas

A river reaching the sea with at least the "delta catchment" (default 12 square degrees; 0 builds none) over ground no higher than 120 m at the apex SHALL split up to 6 cells inland into its own channel plus up to three side branches fanning out and ending where they meet the sea. A side branch finding no sea within reach SHALL be dropped, and a river with no branch left SHALL get no delta.

#### Scenario: Branches reach the sea

- **WHEN** a world with big lowland rivers is generated
- **THEN** each delta apex has at least two outflows, all distributaries, each ending at a sea mouth

### Requirement: Smooth, meandering lines

River lines SHALL be smoothed along whole stems - reaches joined through each confluence along the biggest inflow, the cell staircase straightened to within half a cell, corner-cut, and cut back into reaches where the nodes land on the curve - so rivers do not kink at confluences. Where a reach runs down a relief skeleton valley, its line SHALL instead be that valley's inner channel, from where it enters the valley to where it leaves, with no meander added. Elsewhere, meanders SHALL scale with the river's size and advance unevenly. Lines SHALL be simplified and rounded for storage.

#### Scenario: Bigger rivers meander more

- **WHEN** sinuosity with and without meanders is compared on rivers outside the skeleton domain
- **THEN** larger rivers gain more than small streams, and no stream runs dead straight

#### Scenario: Mountain rivers keep to their valley floor

- **WHEN** a river reach inside the skeleton domain that runs down a skeleton valley is sampled along its line
- **THEN** every point lies within the valley's floor half-width of the valley's curve

#### Scenario: Rivers leave the mountains without a jump

- **WHEN** a river runs from a skeleton valley onto the plains
- **THEN** its line is continuous where it leaves the valley, with no segment longer than a stored cell
