# climate Specification

## Purpose

Defines the climate fields - annual, warmest-month and coldest-month temperature, growing season and rainfall - from physical parameters, so climates follow from the planet rather than being painted.

## Requirements

### Requirement: Temperature from insolation

Annual mean temperature SHALL follow the annual insolation of each latitude implied by the axial tilt, placed at radiative equilibrium, blended towards the global mean by heat transport, set to the chosen mean temperature, and cooled with altitude by the lapse rate. The stage SHALL report the equator and pole sea-level temperatures it produced.

#### Scenario: High tilt warms the poles

- **WHEN** the axial tilt is above 54.7 degrees
- **THEN** the poles come out warmer than the equator

### Requirement: Seasons

The stage SHALL produce warmest-month and coldest-month temperatures from the orbit (tilt, eccentricity, perihelion), damped by thermal inertia that is greater over the ocean and reaches inland by a maritime reach, and the share of the year warm enough to grow.

#### Scenario: Continental interiors are more seasonal

- **WHEN** a world has a large continent
- **THEN** the gap between warmest and coldest month is larger inland than on the coast at the same latitude

### Requirement: Rainfall advected by wind

Rainfall SHALL come from moisture carried by banded prevailing winds (trades, westerlies, polar easterlies), picked up over water and dropped across land per degree travelled and per kilometre climbed above the highest ground already crossed, giving wet windward coasts, dry interiors and rain shadows. Drying SHALL never be expressed per grid cell.

#### Scenario: Rain shadow

- **WHEN** wind crosses a mountain range
- **THEN** the lee side is drier than the windward side

### Requirement: Region climate

Each region SHALL record its mean temperature, warmest and coldest month and mean rainfall.

#### Scenario: A region carries its climate

- **WHEN** a region is inspected after the climate stage
- **THEN** its temperature in °C and rainfall in mm are shown
