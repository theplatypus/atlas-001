# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
