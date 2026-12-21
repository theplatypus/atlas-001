# Spec Delta

## MODIFIED Requirements

### Requirement: Typed stage parameters

Each stage SHALL declare its parameters with defaults and specifications (number with range and step, boolean, choice among labelled options, or text) from which controls are built. Parameter specifications SHALL only name parameters the stage declares. Each specification SHALL carry a label and a one-line summary of at most 90 characters; longer explanations belong to the parameter wiki, not to the specification. A number specification MAY carry a unit, kept out of its label, and SHALL declare whether its range is linear or logarithmic. A logarithmic range SHALL stay positive when its step is added to its minimum. No two parameters, across all stages, SHALL share a label, and a label SHALL name what the parameter applies to where another stage has a parameter of the same kind.

#### Scenario: A choice parameter

- **WHEN** the biomes stage's parameters are shown
- **THEN** "Biome borders" offers exactly "Cell by cell" and "Follow regions"

#### Scenario: Labels are unique

- **WHEN** the labels of every parameter of every stage are listed
- **THEN** no label appears twice

#### Scenario: Two noise stacks, two names

- **WHEN** the land mask's and the height's noise parameters are listed
- **THEN** the land mask's are labelled as continent noise and the height's as terrain noise

#### Scenario: Labels that say what they change

- **WHEN** the land mask's threshold and the biome stage's biases are listed
- **THEN** they are labelled "Sea share", "Biome temperature shift" and "Biome rainfall shift"

#### Scenario: Every parameter summarised

- **WHEN** the specifications of every parameter of every stage are listed
- **THEN** each has a summary of at most 90 characters, and every number specification with a unit has a label without it
