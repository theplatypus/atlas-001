# Spec Delta

## Purpose

Defines how places on the map are named: what a label holds, how it looks and when it shows, and how it is added, changed, moved and removed.

## ADDED Requirements

### Requirement: Labels name places

A label SHALL have a text of 1 to 60 characters, a position, a kind - place, land or water - and a size - large, medium or small. It SHALL stay at its position whatever is regenerated or edited beneath it. A world's labels SHALL be saved in its files and its recipes, and SHALL change no generated output.

Texts SHALL take the letters of languages written in Latin, Greek or Cyrillic script. A character the map cannot draw SHALL be refused when it is entered, and named.

#### Scenario: Names survive regeneration

- **WHEN** a place is named and the world's sea share is then changed
- **THEN** the label is where it was, with its text, kind and size

#### Scenario: A letter the map cannot draw

- **WHEN** a text with a Chinese character is entered
- **THEN** the editor names the character and does not add the label

### Requirement: Adding and editing labels

The details of a dropped pin SHALL offer to name the place, which adds a label there. Clicking a label SHALL select it, before anything beneath it, and SHALL offer its text, kind and size to change, and its removal. A selected label SHALL be draggable, whichever handles are shown, and SHALL record one edit on release. Escape or a click elsewhere SHALL let it go.

#### Scenario: Naming a place

- **WHEN** a pin is dropped, "Name this place" used, and "Port Alder" entered
- **THEN** a label "Port Alder" is drawn at the pin, and the edit log has one more edit

#### Scenario: Moving a label

- **WHEN** a selected label is dragged and released
- **THEN** it is drawn where it was released, one edit is recorded, and no stage is run

### Requirement: How labels show

Labels SHALL be drawn over every map, on the flat map, the globe and 3D relief, upright and never overlapping one another. Each kind SHALL have its own look, and water labels SHALL be blue. Large labels SHALL show at every zoom, medium and small ones only from nearer zooms, and where two would overlap the larger SHALL be kept. A selected label SHALL always show. "Labels" in the layers menu, on by default, SHALL hide or show them all, and SHALL be a display choice that no view or stage changes.

#### Scenario: Sizes by zoom

- **WHEN** a planet with a large, a medium and a small label far apart is seen whole, then zoomed in on each
- **THEN** only the large one shows at first, and each of the others shows once zoomed in on

#### Scenario: Hiding labels

- **WHEN** "Labels" is turned off, and a stage is then opened in the pipeline
- **THEN** no label is drawn, before or after
