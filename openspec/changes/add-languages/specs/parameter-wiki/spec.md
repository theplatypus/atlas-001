# Spec Delta

## ADDED Requirements

### Requirement: Pages without a translation

A page that does not exist in the interface's language SHALL be shown in English, with a note in the interface's language that says so. The wiki's own buttons, lists and messages SHALL be in the interface's language whichever page is shown.

#### Scenario: A page not translated yet

- **WHEN** the interface is in French and a page that exists only in English is opened
- **THEN** the page is shown in English under a note in French, and the list of topics is in French

## MODIFIED Requirements

### Requirement: Parameter facts from the parameter itself

Each parameter section SHALL be headed with the parameter's current label, in the interface's language. Under its heading it SHALL show the facts the parameter itself declares: for a number, its range, unit and default; for a choice, its options and default; for a switch, its default. They SHALL be written in the interface's language. These facts SHALL follow the parameter's declaration, so that changing a label, range or default changes the wiki without editing the page.

#### Scenario: A renamed parameter

- **WHEN** a parameter's label is changed in its declaration and its wiki section is opened
- **THEN** the section is headed with the new label, though its page was not edited

#### Scenario: Range and default

- **WHEN** the axial tilt's section is shown
- **THEN** it shows its range in degrees and its default of 23.4

#### Scenario: Facts in French

- **WHEN** the interface is in French and the axial tilt's section is shown
- **THEN** its heading and facts are in French, with its default written "23,4"
