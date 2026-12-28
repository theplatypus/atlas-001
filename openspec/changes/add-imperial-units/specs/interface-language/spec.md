# Spec Delta

## MODIFIED Requirements

### Requirement: Numbers and units follow the language

Numbers, dates and lists SHALL be written as the chosen language writes them, with its decimal sign, its grouping of thousands and its form of each unit. Coordinates and directions SHALL use the letters of its compass. The language SHALL NOT decide which units are used: choosing one leaves the units as they were. The same kind of quantity SHALL be written the same way wherever it is shown.

#### Scenario: A distance

- **WHEN** a distance of 12,345 km is measured with the ruler in metric units, in each language
- **THEN** it reads "12,345 km" in English and "12 345 km" in French

#### Scenario: A longitude to the west

- **WHEN** a pin is dropped at 12.3 degrees west, in each language
- **THEN** its longitude ends in W in English and in O in French, with a decimal comma in French

#### Scenario: Feet in French

- **WHEN** the interface is in French, units are imperial and a height of 9,843 feet is shown
- **THEN** it reads "9 843 pi"
