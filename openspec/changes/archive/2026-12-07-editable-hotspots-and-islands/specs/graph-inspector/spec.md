# Spec Delta

## ADDED Requirements

### Requirement: Hotspot inspection

Selecting a hotspot SHALL show its id, its position, the plate it lies under, whether it lies under land or sea and, at sea, whether it rises into an island, its track's length in kilometres and its number of volcanoes, and SHALL offer to remove it.

#### Scenario: Inspecting a hotspot

- **WHEN** a hotspot is clicked with hotspot handles shown
- **THEN** the inspector shows its id, plate, land or sea, track length and volcano count

#### Scenario: Removing a hotspot

- **WHEN** "Remove hotspot" is used
- **THEN** the hotspot, its track and its relief are gone after regeneration and the edit is logged
