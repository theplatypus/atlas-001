# Spec Delta

## MODIFIED Requirements

### Requirement: Parameter facts from the parameter itself

Each parameter section SHALL be headed with the parameter's current label, in the interface's language. Under its heading it SHALL show the facts the parameter itself declares: for a number, its range, unit and default; for a choice, its options and default; for a switch, its default. They SHALL be written in the interface's language and in the chosen units. These facts SHALL follow the parameter's declaration, so that changing a label, range or default changes the wiki without editing the page.

#### Scenario: A renamed parameter

- **WHEN** a parameter's label is changed in its declaration and its wiki section is opened
- **THEN** the section is headed with the new label, though its page was not edited

#### Scenario: Range and default

- **WHEN** the axial tilt's section is shown
- **THEN** it shows its range in degrees and its default of 23.4

#### Scenario: Facts in French

- **WHEN** the interface is in French and the axial tilt's section is shown
- **THEN** its heading and facts are in French, with its default written "23,4"

#### Scenario: Facts in feet

- **WHEN** units are imperial and the max elevation's section is shown
- **THEN** its range and default are in feet
