# Spec Delta

## Purpose

Defines the units the interface can measure in, how they are chosen, what is shown and typed in them, and what stays metric whatever is chosen.

## ADDED Requirements

### Requirement: Choosing the units

The preferences SHALL offer metric and imperial units. They SHALL be metric until imperial is chosen, whatever the language or the browser prefers. A choice SHALL apply at once to everything shown, without reloading the page, and SHALL be kept in the browser for later visits. Changing the language SHALL leave it as it was.

#### Scenario: Metric at first

- **WHEN** the editor is opened for the first time in a browser set to American English
- **THEN** elevations are in metres and temperatures in degrees Celsius

#### Scenario: Changing units

- **WHEN** a pin is dropped, a region is selected, a distance is measured and imperial is chosen
- **THEN** the pin's details, the inspector and the ruler are in imperial units, the region is still selected, and the view has not moved

#### Scenario: Remembered

- **WHEN** imperial is chosen, French is chosen, and the page is reloaded
- **THEN** the interface is in French with imperial units

### Requirement: Everything measured is in the chosen units

Every length, height, depth, distance, area, temperature, rainfall, flow and speed the interface shows with a unit SHALL be in the chosen units. In imperial these SHALL be feet, miles, square miles, inches, cubic feet a second and degrees Fahrenheit. A difference between temperatures SHALL be converted as a difference, not as a temperature. Where another requirement names a metric unit for something shown, that is the unit it has in metric. Angles, durations, grid cells, and the exchange of heat in W/m²/K SHALL be the same in both.

#### Scenario: A place in imperial units

- **WHEN** units are imperial and a pin is dropped on land beside a river
- **THEN** its elevation is in feet, its temperature in degrees Fahrenheit, its rainfall in inches a year, its region's area in square miles and its flow in cubic feet a second

#### Scenario: A temperature and a difference

- **WHEN** units are imperial, the mean temperature is 15 °C and the biome temperature shift is 5 °C
- **THEN** they are shown as 59 °F and 9 °F

### Requirement: Worlds stay metric

The chosen units SHALL change nothing that is generated or saved, and switching them SHALL change no parameter, run no stage and mark nothing as changed. Exported files, seeds, the notes stages save with a world, the attributes the inspector lists without a unit and the figures in the wiki's pages SHALL stay as they are.

#### Scenario: Switching back and forth

- **WHEN** a parameter is set to 10,000 ft, and units are switched to metric and back
- **THEN** it reads 3,048 m and then 10,000 ft, it is marked as changed throughout, and no stage runs because of the switches

#### Scenario: The same file

- **WHEN** a world is generated from one seed with default parameters in each of the units, and both are exported
- **THEN** every artifact has the same hash in both files, and their parameters are the same
