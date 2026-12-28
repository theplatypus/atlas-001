# rivers Specification

## Purpose

Defines the river network as a validated directed graph extracted from the discharge: sources, confluences, mouths, dry ends and deltas, with intermittent reaches and smooth, meandering lines.

## Requirements

### Requirement: Rivers from discharge

A cell SHALL carry a river when its discharge reaches the "min catchment" (default 1.2 square degrees of reference runoff, converted to cells for the grid) and it is land outside any lake. A river SHALL start no earlier than the flow stage's channel area, so every river cell sends all its water to a single neighbour. Network nodes SHALL be placed where the network changes shape, and the runs between them SHALL be edges carrying length (great-circle), drop, slope, accumulation, discharge, Strahler order and cell count.

#### Scenario: Rivers never run uphill

- **WHEN** rivers are extracted
- **THEN** every reach ends no higher on the filled surface than it starts

#### Scenario: Discharge never falls along a river without loss

- **WHEN** rivers are extracted with climate influence 0 and "Diffuse flow" at 1
- **THEN** along every reach, discharge never falls from one cell to the next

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

Past the stored scale, river lines SHALL meet the detailed water of the level drawn:

- a river into the sea SHALL end where the detailed land potential crosses zero. It SHALL be cut where it first reaches the detailed sea, or lengthened until it reaches it, by at most one stored cell, along its last segment, or turned aside from it as little as it takes. A reach the detailed sea covers whole SHALL NOT be drawn, and the reach above it SHALL end on the shore in its place;
- a river into a lake SHALL end on the lake's detailed shore, and a lake's outflow SHALL start on it, cut or lengthened in the same way.

#### Scenario: Mouths on the coast

- **WHEN** sea mouths are checked against the coast field
- **THEN** each lies at sea or within a tenth of a cell of it

#### Scenario: Mouths on the detailed shore

- **WHEN** every river reaching the sea is drawn at level 8
- **THEN** every point of its line but the last is on land at level 8, and the last lies within a tenth of a lattice step of the detailed shore drawn in the same tile

#### Scenario: Rivers meet the detailed lake shore

- **WHEN** every river into a lake, and every lake outflow, is drawn at level 6
- **THEN** each ends or starts within a tenth of a lattice step of the lake's detailed shore, and no other point of it lies inside the lake

### Requirement: Intermittent reaches

A reach that ends at a sink, or with less than 85% of the most discharge it carried, SHALL be marked intermittent.

#### Scenario: Reaches into sinks are intermittent

- **WHEN** a reach ends at a sink
- **THEN** it is intermittent

### Requirement: Deltas

A river reaching the sea with at least the "delta catchment" (default 12 square degrees; 0 builds none) over ground no higher than 120 m at the apex SHALL split up to 6 cells inland into its own channel plus up to three side branches ending where they meet the sea. Side branches SHALL peel off the channel as it is drawn, to either side of it. Where several rivers join in the last cell before the sea, only the one carrying the most water SHALL build a delta. A side branch finding no sea within reach, or no way there clear of other rivers, SHALL be dropped, and a river with no branch left SHALL get no delta.

Where a river runs out over a delta lobe the height stage built, it SHALL build its delta on the lobe, whatever its catchment, unless "delta catchment" is 0. The apex SHALL then lie where the river enters the lobe, at most one cell from the land mask's coast, and every branch SHALL end on the lobe's own shore. The rules above SHALL hold there too: one river to a mouth, and branches clear of other rivers. A river with no branch left SHALL cross the lobe as a single channel.

#### Scenario: Branches reach the sea

- **WHEN** a world with big lowland rivers is generated
- **THEN** each delta apex has at least two outflows, all distributaries, each running down to a sea mouth, whether or not a smaller river joins it on the way

#### Scenario: Branches keep clear of rivers

- **WHEN** the `bench-1` and `bench-3` continents are generated
- **THEN** no side branch meets its own channel or any other river but at the apex, and no two deltas share a mouth

#### Scenario: Branches cross the lobe

- **WHEN** the `bench-1`, `bench-2` and `bench-3` continents are generated with deposition at 1
- **THEN** at least one river splits on a lobe, and every delta on a lobe has its apex within one cell of the land mask's coast and every branch ending at sea beside a lobe cell

#### Scenario: No deltas on lobes at 0

- **WHEN** a world with delta lobes is generated with "delta catchment" at 0
- **THEN** no river splits, and each river that reaches a lobe crosses it to the lobe's shore

### Requirement: Smooth, meandering lines

River lines SHALL be smoothed along whole stems - reaches joined through each confluence along the biggest inflow, the cell staircase straightened to within half a cell, corner-cut, and cut back into reaches where the nodes land on the curve - so rivers do not kink at confluences. Where a reach runs down a relief skeleton valley, its line SHALL instead be that valley's inner channel, from where it enters the valley to where it leaves or joins a bigger river, with no meander added. Elsewhere, meanders SHALL scale with the river's size and advance unevenly, and SHALL swing no more than 0.4 of the distance to the nearest other river. With "Even bends to the poles" (on by default for a new world), meanders SHALL be measured along the ground, so that they keep their shape at every latitude and in every direction. Lines SHALL be simplified and rounded for storage.

#### Scenario: Bigger rivers meander more

- **WHEN** sinuosity with and without meanders is compared on rivers outside the skeleton domain
- **THEN** larger rivers gain more than small streams, and no stream runs dead straight

#### Scenario: Meanders keep their shape near the poles

- **WHEN** the turns of long reaches past 70° of latitude are compared, on the ground, with those of reaches near the equator running the same way
- **THEN** they are less than twice as sharp, for reaches running east or west and for reaches running north or south

#### Scenario: A world saved before bends were measured along the ground

- **WHEN** a world saved, whole or as a recipe, without "Even bends to the poles" is loaded and regenerated
- **THEN** the switch is off, and its rivers are identical to those it was saved with

#### Scenario: Mountain rivers keep to their valley floor

- **WHEN** a river reach inside the skeleton domain that runs down a skeleton valley is sampled along its line
- **THEN** every point lies within the valley's floor half-width of the valley's curve

#### Scenario: Rivers leave the mountains without a jump

- **WHEN** a river runs from a skeleton valley onto the plains
- **THEN** its line is continuous where it leaves the valley, with no segment longer than a stored cell

### Requirement: Reaches meet only at nodes

The stored lines of two reaches SHALL NOT cross, touch or share a stretch anywhere but at a node they share, and no reach's line SHALL cross or touch itself. Two rivers MAY end at the same place in the sea or a lake, and one MAY end where a lake's outflow starts.

Where a river's line meets a bigger river's, it SHALL end there, at a confluence on the bigger river, even where flow routing joined them farther down or not at all. Nothing SHALL be drawn of the smaller river below that confluence. Rivers that join in the last cell before the sea or a lake SHALL meet at a junction, from which one reach runs to the mouth. The exception is a river whose skeleton valley meets the other's only under the sea: it SHALL end at a mouth of its own, where its valley's channel reaches the coast, and its water SHALL NOT be counted on the other river.

Where a side valley's river joins the river down another valley, their confluence SHALL be no farther up that valley than two floor half-widths above the side valley's mouth, unless it lies on the floors of both valleys. A river SHALL NOT turn back up a valley it runs down to reach a confluence or its mouth.

A confluence's elevation SHALL be no higher than any node that flows into it and no lower than the node it flows into. A reach's discharge SHALL include every river that joins it above its downstream end.

#### Scenario: No crossings

- **WHEN** the regions `bench-1` and `zoom-detail` and the continents `bench-1`, `bench-2` and `bench-3` are generated
- **THEN** no two stored reaches cross, touch or share a stretch away from a node they share, and none meets itself

#### Scenario: No crossings on a planet

- **WHEN** the `bench-1` planet is generated
- **THEN** the same holds, across the antimeridian too

#### Scenario: Two rivers down one valley

- **WHEN** two rivers run down the same skeleton valley
- **THEN** they are one river from the place where their lines first meet, which is a junction

#### Scenario: Rivers joining at the shore

- **WHEN** two rivers drain into the same last cell before the sea or a lake
- **THEN** they meet at a junction, and the mouth has a single inflow

#### Scenario: Valleys that meet under the sea

- **WHEN** the regions `s1`, `s8` and `s10` are generated, where two rivers drain into the same last cell down valleys that only meet below the coast
- **THEN** each river has its own mouth, on the coast in its own valley

#### Scenario: Side valleys in another order than flow routing's

- **WHEN** the region `s23` is generated, where side valleys join a trunk in another order than flow routing has their rivers join
- **THEN** each river keeps to its own valley down to where that valley comes in

#### Scenario: Moved confluences stay downhill

- **WHEN** any reach is followed from its upstream node to its downstream node
- **THEN** the recorded elevation does not rise

### Requirement: Rivers continuous on the sphere

On a planet, a river SHALL run across a pole, the antimeridian or an edge between faces of the planet's grid as one continuous line, with no gap and no jump in longitude larger than the distance between its points, and its length SHALL be measured along great circles. No river mouth SHALL record the edge of the world as what it flows into.

#### Scenario: A river over a face edge

- **WHEN** a planet's rivers are extracted
- **THEN** every reach whose cells lie on two faces is one line whose consecutive points are never more than two cell widths apart on the ground

#### Scenario: No mouth at the edge of a planet

- **WHEN** a planet's rivers are extracted
- **THEN** every mouth flows into the sea or a lake

### Requirement: Rivers join and end on the ground's own measure

On a planet, the distances within which rivers meet, share a confluence or fork into a delta SHALL be measured on the ground, the same in every direction and at every latitude, and rivers SHALL meet only at nodes across the antimeridian, the poles and the edges between faces of the planet's grid.

#### Scenario: No crossings near a pole

- **WHEN** a planet with land over a pole is generated
- **THEN** above 75 degrees of latitude no two rivers cross or touch except at a node

#### Scenario: A delta at high latitude

- **WHEN** a river builds a delta above 65 degrees of latitude
- **THEN** its branches leave the channel by angles on the ground between the smallest and largest found on deltas below 45 degrees, to within 20%
