# terrain Specification

## Purpose

Defines the elevation field: modest uplands from noise, mountains from the plates alone up to a ceiling, micro-relief that breaks up plains, and the sea floor, plus per-region elevation statistics.

## Requirements

### Requirement: Land above the sea, sea below it

The height stage SHALL produce an elevation field in metres at the world's resolution with every land cell above sea level and every sea cell below it, within the maximum elevation and maximum depth.

#### Scenario: Limits are respected

- **WHEN** a world is generated
- **THEN** no elevation exceeds the maximum elevation and no depth exceeds the maximum depth

### Requirement: Uplands from noise, independent of the peaks

Hills, uplands and plateaus SHALL come from noise - provinces deciding where ground is calm or rough, fractal relief blended towards ridges, redistribution, terracing and domain warping - and SHALL stay within "upland relief" (default 1600 m) whatever the maximum elevation is.

#### Scenario: Raising the peaks does not lift the plains

- **WHEN** the maximum elevation is raised from 7000 m to 10000 m
- **THEN** the median land elevation changes by only a few percent

### Requirement: Mountains from tectonics only

Mountains SHALL rise only where the uplift field is positive, highest at the core of the hardest collisions, where they reach "max elevation" (default 7000 m), which SHALL also be a ceiling. "Tectonic influence" SHALL set how much the plates decide; at 0 there SHALL be no mountains. Rifts SHALL sink the ground without taking it below sea level.

#### Scenario: No plates, no mountains

- **WHEN** tectonic influence is 0
- **THEN** no land rises above the upland relief plus micro-relief

### Requirement: Micro-relief on plains

Low rises a few cells across ("micro-relief size", default 1 world unit) and a few tens of metres high ("micro-relief", default 30 m) SHALL be laid over the land, strongest on plains, never below the ramp and fading to nothing at the shore, so water on a plain gathers into valleys.

#### Scenario: Plains stop draining in combs

- **WHEN** micro-relief is on rather than 0
- **THEN** the share of river cells running side by side in the same direction falls markedly

### Requirement: Sea floor

Sea depth SHALL rise from the shore over a continental shelf to basins, shallowed by ridges and arcs and deepened by trenches from the uplift field.

#### Scenario: Trenches deepen the sea

- **WHEN** a subduction trench lies offshore
- **THEN** the sea floor there is deeper than the surrounding basin

### Requirement: Region elevation statistics

The height stage SHALL record each region's minimum, mean and maximum elevation.

#### Scenario: Ordered statistics

- **WHEN** heights are computed
- **THEN** every region has min, mean and max with min ≤ mean ≤ max
