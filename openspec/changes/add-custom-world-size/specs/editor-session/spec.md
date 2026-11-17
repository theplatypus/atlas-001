## ADDED Requirements

### Requirement: Choosing the world size

The size control, in the World panel and on the welcome card alike, SHALL offer the Region, Continent and Planet presets and a Custom option. Choosing Custom SHALL show inputs for width and height in degrees and centre latitude and longitude, starting from the footprint of the size selected before, and SHALL show the footprint that will actually be used once limits are applied. The same size choice SHALL be shared by both places. "Generate new world", the dice and "Generate a world" SHALL build the world at the chosen size. A world whose extent matches no preset - generated at a custom size or imported - SHALL show its footprint in the size control.

#### Scenario: Generating at a custom size

- **WHEN** Custom is chosen in the World panel, width 90 and height 30 entered, and "Generate new world" used
- **THEN** the new world's extent is 90 by 30 degrees around the entered centre

#### Scenario: Custom from the welcome card

- **WHEN** a visitor chooses Custom on the welcome card, enters a size and uses "Generate a world"
- **THEN** a world is generated from a random seed at that size, and the World panel shows the same custom size

#### Scenario: Custom starts from the previous size

- **WHEN** Continent is selected and then Custom
- **THEN** the inputs show width 120, height 80 and a centre at 0 degrees east and 30 degrees north

#### Scenario: Limits are shown, not hidden

- **WHEN** a centre latitude of 80 is entered with height 40
- **THEN** the control shows that the world will span 45 to 85 degrees north

#### Scenario: An imported world of another size

- **WHEN** a world saved at a custom size is imported
- **THEN** the size control shows Custom with that world's footprint
