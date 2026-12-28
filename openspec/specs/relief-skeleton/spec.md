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

Across a collision belt, trunk valleys SHALL tend to run along the belt and their tributaries across it, as in folded ranges. "Strike alignment" (default 0.2, range 0-1) SHALL set how strongly the belt's direction steers the valleys; at 0 the drainage SHALL ignore the belt's direction.

#### Scenario: Long valleys run along the belt

- **WHEN** the valley length inside a long collision belt is split by the angle of each segment to the belt's direction, at strike alignment 0.5 and 0
- **THEN** valleys of the highest two orders have a larger share of their length within 30 degrees of the belt's direction at 0.5 than at 0

#### Scenario: Tributaries cut across

- **WHEN** the same measure is taken for first-order valleys at strike alignment 0.5
- **THEN** more of their length lies within 30 degrees of the belt's normal than within 30 degrees of its direction

### Requirement: Mountain heights from uplift

The skeleton's elevations SHALL come from uplift raising the ground and running water wearing it down until they balance. The highest crests SHALL stand at the core of the hardest collisions and reach "max elevation" there, which SHALL stay a ceiling. Old ranges and hotspot volcanoes SHALL rise to their own heights, "Ancient ranges" and "Hotspot relief", independent of "max elevation". "Erosion" (default 1) SHALL set how deeply valleys are cut below the crests; at 0 no valley SHALL be carved and the mountains SHALL be the high ground alone.

The water wearing a valley SHALL be its drained area, each point's own area weighted by its preliminary runoff relative to the mean runoff over the skeleton domain, raised to the power "Rain-driven erosion" (0 to 1, default 1 for a new world), and the weight held between 0.1 and 3. At 0, every point SHALL weigh its area alone, as without the setting.

#### Scenario: The hardest collision holds the highest peak

- **WHEN** a world with tectonic influence at its default is generated
- **THEN** its highest point lies within a belt's width of the strongest uplift, is at most the maximum elevation, and is within 10% of it

#### Scenario: More erosion, deeper valleys

- **WHEN** erosion is raised from 0.5 to 1.5
- **THEN** the median depth of valley beds below the nearest ridge crest grows, and the highest crest changes by at most 10% of the maximum elevation

#### Scenario: No erosion, no valleys

- **WHEN** erosion is 0
- **THEN** the mountain elevation equals the high ground everywhere

#### Scenario: The wet flank is cut deeper

- **WHEN** a range crossed by the prevailing wind, whose windward flank gets at least twice the preliminary runoff of its lee, is generated with "Rain-driven erosion" at 1 and at 0
- **THEN** at 1, the median depth of its windward valley beds below the nearest ridge crest, less that of its lee valley beds, is larger than at 0

#### Scenario: Area alone at 0

- **WHEN** "Rain-driven erosion" is 0, or a world saved before it existed is regenerated
- **THEN** the skeleton's anchors, identifiers and elevations are identical to those without the setting

### Requirement: Glacial valleys

Where the ground a valley drains, halfway between its bed and the high ground above it, lies near or above the snowline, ice SHALL gather along it and flow down to where it melts. Where ice ran, the valley SHALL become a trough: a wider, flatter floor and walls that rise late and steeply. Its bed SHALL be lowered the more ice runs through it, so it MAY fall below the bed downstream, leaving a basin. "Glaciation" (default 1) SHALL set how much ice carves; at 0 no valley SHALL be changed by ice. Ice SHALL leave beds below 200 m as they are, and SHALL never lower a bed below sea level.

"Snowline" SHALL decide where ice gathers. With "Latitude", the snowline SHALL be about 600 m at the poles, rising with the cosine of latitude to 5,200 m at the equator. With "Climate" (the default for a new world), each point's ice balance SHALL come from the preliminary climate at that ground's height: snow from the rainfall of the months at or below 0 °C, melt in proportion to the positive degree-days of the warmer months, the months following a cosine from the coldest to the warmest. The snowline is then the height at which snow and melt balance, so it is lower where more snow falls and higher where the summers are warmer.

#### Scenario: Troughs above the snowline

- **WHEN** the valleys of order 2 or more of a range rising above the snowline are compared with glaciation on and at 0
- **THEN** with glaciation on, ice runs through every one whose bed lies above the snowline, and where enough ice ran to make a floor at least half as wide again, the bed above 200 m is lower

#### Scenario: Basins where glaciers ended

- **WHEN** a world whose ranges rise above the snowline is generated with glaciation on
- **THEN** some valleys have beds lower than the bed downstream of them, and with glaciation at 0 none do

#### Scenario: No ice below the snowline

- **WHEN** a range rises nowhere above the snowline
- **THEN** glaciation leaves its skeleton exactly as it is at 0

#### Scenario: A dry range holds less ice

- **WHEN** the ice balance is computed for the same temperatures with a rainfall of 2000 mm and of 500 mm a year
- **THEN** the height at which the balance crosses zero is at least 300 m higher with 500 mm

#### Scenario: The climate's snowline is Earth-like

- **WHEN** a world with Earth's defaults is generated with "Snowline" set to "Climate"
- **THEN** over the anchors between 40 and 50 degrees of latitude with at least 800 mm of preliminary rainfall, the median height at which the ice balance crosses zero lies between 2000 and 4000 m

#### Scenario: Latitude is today's ice

- **WHEN** "Snowline" is "Latitude", or a world saved before the setting existed is regenerated
- **THEN** every anchor's bed elevation and glacial weight are identical to those without the setting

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

### Requirement: Calibration worlds and windows

The skeleton's calibration SHALL be measured on fixed worlds and fixed places, so that every measure can be repeated:

- the calibration worlds are the region and continent presets, each generated from the seeds `bench-1`, `bench-2` and `bench-3` with default parameters;
- the calibration windows of a world are circles of 5 km radius centred on stored valley anchors that drain 1,000 to 4,000 km² and have a ridge crest above 3,500 m within 20 km. They are taken highest bed first, each at least 47 km from the ones already taken, up to eight per world;
- a measure's value for a preset is its median over the three seeds.

All measures SHALL be in metres and degrees as generated, with no vertical stretch.

#### Scenario: Same worlds, same windows

- **WHEN** the calibration windows are found twice for the same calibration world
- **THEN** both runs give the same centres in the same order

#### Scenario: Windows lie in high mountains

- **WHEN** the calibration windows of each calibration world are found
- **THEN** there are at least four per world, and each centre lies inside the skeleton domain where the skeleton alone shapes the elevation

### Requirement: Drainage like real ranges

The stored valley tree SHALL have the proportions of real mountain drainage, measured on the calibration worlds:

- valley length SHALL grow with the area drained as Hack's law finds in real basins, with an exponent between 0.5 and 0.62;
- the number of valleys SHALL fall from one Strahler order to the next by Horton's bifurcation ratio of real networks, about 3 to 5;
- across a straight range, the valleys that rise near the main divide SHALL leave the mountain front at a spacing of about half the range's half-width, as Hovius found for linear mountain belts.

#### Scenario: Hack's law

- **WHEN**, on each calibration world, the length of the longest valley path upstream of every stored anchor draining 1,000 to 100,000 km², and at least 25 times the smallest area a stored anchor drains, is measured along the valley curves, and fitted against the area drained as a power law
- **THEN** the median exponent of each preset is between 0.5 and 0.62

#### Scenario: Bifurcation ratio

- **WHEN** the stored valleys of each calibration world are counted by Strahler order, for each pair of successive orders with at least 10 valleys in the higher one
- **THEN** the median ratio of the two counts is between 3 and 5 for each preset, and no single ratio is below 2 or above 7

#### Scenario: Outlets spaced by the range's width

- **WHEN** a world that is all land, with one straight collision belt at least 1,000 km long, is generated at the default strike alignment, and the valleys whose heads lie within a quarter of the belt's half-width of its main divide are followed to the edge of the skeleton domain on each side
- **THEN** the mean distance between neighbouring outlets along that edge is between 1/2.6 and 1/1.6 of the distance from the main divide to the edge

### Requirement: Relief like real ranges

The skeleton's elevation SHALL have the relief, hypsometry and valley floors of real high mountain ranges, measured on the calibration worlds before finer tributaries and finishing erosion:

- the relief within 5 km of a point in the high mountains SHALL be that of active ranges, about 1 to 2 km;
- the ground SHALL be spread between valley floors and crests as in mature mountain catchments, its mean lying 35 to 60 % of the way from the lowest to the highest point;
- a valley's floor SHALL widen with the area it drains as real valley floors do, roughly as the area to a power between 0.25 and 0.45.

#### Scenario: Relief within a window

- **WHEN** the skeleton's elevation is sampled every 100 m in every calibration window
- **THEN** the median difference between the highest and the lowest sample of a window is between 1,000 and 2,000 m for each preset

#### Scenario: Hypsometry

- **WHEN** the same samples are taken
- **THEN** the median of (mean − lowest) / (highest − lowest) over the windows is between 0.35 and 0.6 for each preset

#### Scenario: Floors widen with the area drained

- **WHEN** the skeleton's elevation is sampled across stored valleys of the calibration worlds draining 10 to 10,000 km², every 20 m along lines square to the valley, and each floor's width is taken as the width of ground within 5 % of the local relief of the bed
- **THEN** the floor width fitted against the area drained as a power law has an exponent between 0.25 and 0.45, and a valley draining 1,000 km² has a floor between 0.2 and 2.5 km wide

### Requirement: Calibration report

A calibration script SHALL generate the calibration worlds, take every measure of "Drainage like real ranges", "Relief like real ranges" and the mountain measures of `zoom-detail`, and print, for each measure and preset, the value per seed, the median, the target band and the published source of the band. It SHALL exit with an error naming every measure whose median lies outside its band. It SHALL also print the mountain-lab comparison as a reference that is not checked. Every test run SHALL check a quicker subset of the measures on the region `bench-1`.

#### Scenario: Every measure is reported

- **WHEN** the calibration script is run
- **THEN** it prints a line for every measure of this capability and of `zoom-detail`'s mountain scenarios, for the region and the continent, each with its band and source

#### Scenario: A measure out of its band fails

- **WHEN** a constant is changed so that a measure's median leaves its band, and the script is run
- **THEN** it exits with an error that names that measure

#### Scenario: The same report twice

- **WHEN** the calibration script is run twice on the same code
- **THEN** both reports are identical apart from durations

### Requirement: A preliminary climate for the relief

When "Snowline" is "Climate" or "Rain-driven erosion" is above 0, the relief skeleton stage SHALL first compute a preliminary climate: the climate stage's model, with the climate stage's parameters, run on a grid of a quarter of the height grid's resolution, over the ground as it stands before valleys are cut. That ground SHALL be the land terrain outside the skeleton's domain, and inside it the mean height the mountains are expected to keep, estimated from the target heights their uplift follows, since the valleys and ridges are not known yet. The preliminary climate SHALL give, at any point of the skeleton, the annual mean, warmest-month and coldest-month temperature at sea level, the rainfall, and the runoff from rainfall and potential evaporation. Its runoff SHALL be output on its own grid for the height stage. It SHALL be deterministic and SHALL NOT replace the climate stage's fields.

#### Scenario: Close to the final climate away from the ranges

- **WHEN** a continent is generated with "Snowline" set to "Climate"
- **THEN** over land below 500 m and more than 3 stored cells from the skeleton domain, the median of the preliminary rainfall's ratio to the climate stage's is between 0.75 and 1.33

#### Scenario: A colder planet regenerates its relief

- **WHEN** the climate stage's mean temperature is changed on a world with "Snowline" set to "Climate"
- **THEN** the relief skeleton, the height and every stage after them are regenerated

#### Scenario: Nothing to compute without the coupling

- **WHEN** "Snowline" is "Latitude" and "Rain-driven erosion" is 0
- **THEN** no preliminary climate is computed and the skeleton is identical to the one without these settings

### Requirement: The skeleton covers the whole planet

On a planet, the relief skeleton's points, its domain and its elevation function SHALL cover the whole sphere, poles included. Point spacing SHALL be measured on the ground, so it does not shrink towards the poles, and a valley or ridge SHALL run across a pole, the antimeridian or an edge between faces of the planet's grid without a break.

#### Scenario: Spacing does not shrink near the poles

- **WHEN** a planet's skeleton is generated over a mountain belt that reaches 85 degrees of latitude
- **THEN** the median spacing between neighbouring skeleton points above 75 degrees is within 20% of the median spacing in the same belt below 45 degrees

#### Scenario: A valley across a face edge

- **WHEN** a skeleton valley crosses an edge between two faces of a planet's grid
- **THEN** its bed elevation at the crossing differs by less than 1 m between the two faces, and its curve has no gap

### Requirement: The preliminary climate covers the whole planet

On a planet, the preliminary climate SHALL cover the whole sphere, from the same model as the climate stage's, with no seam at the antimeridian, at the poles or between faces of the planet's grid, so that snowlines and rain-driven erosion do not change across them.

#### Scenario: Snowline across a face's edge

- **WHEN** the height at which the ice balance crosses zero is compared on either side of an edge between two faces, over ground of the same height
- **THEN** it differs by no more than between points as far apart within a face
