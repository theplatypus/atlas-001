# relief-skeleton Specification

## Purpose

Defines the relief skeleton: the ridges and connected valley tree, generated from the plates' uplift, that mountain elevation is computed from at every scale, and the mountain-lab reference this elevation model is calibrated against.

## Requirements

### Requirement: Reference mountain patch

The project SHALL contain an exact reproduction of the mountain-lab experiment: given its default anchors, seed 4317, five side valleys and variation 0.75, it SHALL produce the experiment's 360 × 360 heightmap after nine erosion passes. Encoding each sample in row-major order as `round(height × 1,000,000)`, a signed 32-bit little-endian integer, SHALL give the SHA-256 digest `9a96394209aead614d68b985a30fd3d0faec4cdfd59804d33800191b962a9aeb`. A development page SHALL render it with the experiment's shading, and SHALL let its seed, side-valley count and variation be changed and its anchors be dragged as in the experiment.

#### Scenario: Bit-for-bit reproduction

- **WHEN** the reference patch is generated with its defaults
- **THEN** its digest is the one above, and the samples at (0, 0), (180, 180), (80, 226) and (359, 359) equal 0.13239075719074556, 0.07212902044637733, 0.022634762993214288 and 0.1697813061044994

#### Scenario: Anchors stay where they are put

- **WHEN** the reference curves are built at any seed and variation
- **THEN** every anchor lies exactly at its curve sample 64 × its index, and every tributary's first point is the parent anchor it joins

### Requirement: The relief skeleton stage

A relief skeleton stage SHALL run after intra-plate relief and before height. It SHALL cover the mountainous land, the skeleton domain: land where the plates' uplift, the old ranges or the hotspot volcanoes would raise the ground by more than a threshold, plus a margin. It SHALL output a valley tree and a set of ridge curves for that domain. The same seed, parameters, inputs and edits SHALL give the same skeleton. Where tectonic influence is 0, or the world has no such ground, the skeleton SHALL be empty and the elevation SHALL come from the other terrain rules alone.

#### Scenario: Mountains have a skeleton, plains do not

- **WHEN** a world with collision belts is generated
- **THEN** every land cell raised by a belt by more than 1,000 m lies inside the skeleton domain, and no ridge or valley lies more than the margin outside land raised by more than the threshold

#### Scenario: No plates, no skeleton

- **WHEN** tectonic influence is 0
- **THEN** the skeleton has no valleys and no ridges

#### Scenario: Same seed, same skeleton

- **WHEN** a world is generated twice from the same seed and parameters
- **THEN** both skeletons have the same anchors, with the same identifiers, positions and elevations

### Requirement: A connected valley tree

Valleys SHALL form trees. Each valley SHALL be an ordered list of anchors from its mouth upstream, each anchor carrying a position, a bed elevation and the area it drains. A tributary's mouth SHALL be an anchor of its parent valley, shared rather than copied. Every trunk SHALL end at an outlet: the sea, a lake, the world's edge where it drains, or the edge of the skeleton domain where it leaves for the plains. Bed elevation SHALL never rise downstream except across a basin dug by ice, and the area drained SHALL never fall downstream. Valleys SHALL NOT cross one another or a ridge.

#### Scenario: Every valley reaches an outlet

- **WHEN** any valley's downstream path is followed through its parents
- **THEN** it ends at an outlet, and no valley is visited twice

#### Scenario: Water runs downhill without ice

- **WHEN** a world is generated with glaciation at 0
- **THEN** along every valley, each anchor's bed is no higher than the anchor upstream of it, and each tributary's mouth is no lower than the parent's bed at that anchor

#### Scenario: Confluences are shared

- **WHEN** a parent's anchor at a confluence is moved
- **THEN** every tributary joining there starts at the new position

### Requirement: Ridges along the divides

Ridge curves SHALL follow the divides between the catchments of the skeleton's larger valleys. Each ridge anchor SHALL carry a crest elevation at least as high as the bed of every valley within a wall's width of it. The high ground between valleys SHALL be computed from the ridge crests.

#### Scenario: Ridges stand above their valleys

- **WHEN** ridge anchors are compared with the beds of valleys within a wall's width of them
- **THEN** every crest is higher than every such bed

#### Scenario: Ridges separate catchments

- **WHEN** the nearest valley on each side of a ridge is found, at the middle of each of its spans
- **THEN** the two valleys drain to different trunks, or join only downstream of where the ridge ends

### Requirement: Valleys follow the grain of the range

Across a collision belt, trunk valleys SHALL tend to run along the belt and their tributaries across it, as in folded ranges. "Strike alignment" (default 0.5, range 0-1) SHALL set how strongly the belt's direction steers the valleys; at 0 the drainage SHALL ignore the belt's direction.

#### Scenario: Long valleys run along the belt

- **WHEN** the valley length inside a long collision belt is split by the angle of each segment to the belt's direction, at strike alignment 0.5 and 0
- **THEN** valleys of the highest two orders have a larger share of their length within 30 degrees of the belt's direction at 0.5 than at 0

#### Scenario: Tributaries cut across

- **WHEN** the same measure is taken for first-order valleys at strike alignment 0.5
- **THEN** more of their length lies within 30 degrees of the belt's normal than within 30 degrees of its direction

### Requirement: Mountain heights from uplift

The skeleton's elevations SHALL come from uplift raising the ground and running water wearing it down until they balance. The highest crests SHALL stand at the core of the hardest collisions and reach "max elevation" there, which SHALL stay a ceiling. Old ranges and hotspot volcanoes SHALL rise to their own heights, "Ancient ranges" and "Hotspot relief", independent of "max elevation". "Erosion" (default 1) SHALL set how deeply valleys are cut below the crests; at 0 no valley SHALL be carved and the mountains SHALL be the high ground alone.

#### Scenario: The hardest collision holds the highest peak

- **WHEN** a world with tectonic influence at its default is generated
- **THEN** its highest point lies within a belt's width of the strongest uplift, is at most the maximum elevation, and is within 10% of it

#### Scenario: More erosion, deeper valleys

- **WHEN** erosion is raised from 0.5 to 1.5
- **THEN** the median depth of valley beds below the nearest ridge crest grows, and the highest crest changes by at most 10% of the maximum elevation

#### Scenario: No erosion, no valleys

- **WHEN** erosion is 0
- **THEN** the mountain elevation equals the high ground everywhere

### Requirement: Glacial valleys

Where the ground a valley drains, halfway between its bed and the high ground above it, lies near or above the snowline (about 600 m at the poles, rising with the cosine of latitude to 5,200 m at the equator), ice SHALL gather along it and flow down to where it melts. Where ice ran, the valley SHALL become a trough: a wider, flatter floor and walls that rise late and steeply. Its bed SHALL be lowered the more ice runs through it, so it MAY fall below the bed downstream, leaving a basin. "Glaciation" (default 1) SHALL set how much ice carves; at 0 no valley SHALL be changed by ice. Ice SHALL leave beds below 200 m as they are, and SHALL never lower a bed below sea level.

#### Scenario: Troughs above the snowline

- **WHEN** the valleys of order 2 or more of a range rising above the snowline are compared with glaciation on and at 0
- **THEN** with glaciation on, ice runs through every one whose bed lies above the snowline, and where enough ice ran to make a floor at least half as wide again, the bed above 200 m is lower

#### Scenario: Basins where glaciers ended

- **WHEN** a world whose ranges rise above the snowline is generated with glaciation on
- **THEN** some valleys have beds lower than the bed downstream of them, and with glaciation at 0 none do

#### Scenario: No ice below the snowline

- **WHEN** a range rises nowhere above the snowline
- **THEN** glaciation leaves its skeleton exactly as it is at 0

### Requirement: Mountain elevation from the skeleton

Inside the skeleton domain, the elevation at any point SHALL be a deterministic function of the skeleton, the world's seed and parameters, and the point, using the mountain-lab model in world units:

- each curve SHALL pass through its anchors as a Catmull–Rom spline, bent between them by seeded noise tapering to nothing at each anchor, by up to "variation" (default 0.75);
- the high ground SHALL rise to the ridge crests;
- each valley SHALL lower it to a bed following the valley's profile, with a floor whose width grows with the area drained and tapers upstream, two walls shaped independently of each other with seeded spurs and gullies, and a shallow inner channel wandering across the floor;
- every valley SHALL carve the same high ground, the lowest result winning, so the result does not depend on the order in which valleys are taken.

The function SHALL give the same value for the same point on any thread. At the edge of the domain it SHALL blend smoothly into the terrain outside.

#### Scenario: Order does not matter

- **WHEN** the elevation is computed with the valleys taken in two different orders
- **THEN** every sample is identical

#### Scenario: Beds follow the profile

- **WHEN** the elevation is sampled on a valley's curve at an anchor, inside the skeleton domain
- **THEN** it lies within 2% of the local relief of the anchor's bed elevation

#### Scenario: Two different walls

- **WHEN** the elevation is sampled along lines at equal distances on either side of a valley of order 2 or more
- **THEN** the two profiles of spurs and gullies are not mirror images: their correlation is below 0.5

#### Scenario: Variation 0 is the plain spline

- **WHEN** variation is 0
- **THEN** every valley and ridge follows the Catmull–Rom spline through its anchors exactly

### Requirement: Skeleton density within budget

The skeleton's resolution SHALL follow the world's size, so that its generation stays within the generation-time budget: as fine as about 5 km between valleys on a region, coarser on larger worlds, with the number of points used capped. The anchors stored SHALL be capped too: at most 60,000 for any world, so a saved world stays a manageable size. Finer valleys SHALL be added by close-zoom detail, not stored.

#### Scenario: A region resolves alpine valleys

- **WHEN** a region-size world with collision belts is generated
- **THEN** the median distance between neighbouring valleys of order 1 inside its belts is at most 8 km

#### Scenario: A planet stays within its caps

- **WHEN** a planet is generated
- **THEN** its skeleton stores at most 60,000 anchors
