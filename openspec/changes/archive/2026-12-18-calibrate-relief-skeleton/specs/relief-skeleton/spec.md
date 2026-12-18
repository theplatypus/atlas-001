# Spec Delta

## ADDED Requirements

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
