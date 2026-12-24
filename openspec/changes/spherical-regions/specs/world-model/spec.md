## ADDED Requirements

### Requirement: Planets saved before spherical regions

A world saved without the "Planet borders" setting, whole or as a recipe, SHALL load with it set to "On the flat map", so that its regions, their neighbours and their statistics regenerate as they were made. Setting it to "On the sphere" SHALL regenerate the regions and every stage after them, and SHALL leave the control points where they are.

#### Scenario: A planet saved before spherical regions

- **WHEN** a planet saved without the setting, whole or as a recipe, is loaded and regenerated
- **THEN** every field, graph and geometry it had when it was saved is regenerated identical

#### Scenario: Moving a saved planet to the sphere

- **WHEN** "Planet borders" is set to "On the sphere" on that planet
- **THEN** its regions and every stage after them are regenerated, and its control points and region identifiers are unchanged
