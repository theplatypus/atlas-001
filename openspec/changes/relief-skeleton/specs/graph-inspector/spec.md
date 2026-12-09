# Spec Delta

## ADDED Requirements

### Requirement: Valley and ridge inspection

Selecting a valley SHALL show its id, its order, its length in kilometres, the area it drains, the bed elevation at its mouth and at its head, whether ice ran in it, and the valley it joins. It SHALL highlight the valley and offer to remove it, with every valley upstream of it. Selecting a ridge SHALL show its id, its length and its highest and lowest crest elevations.

#### Scenario: Inspecting a valley

- **WHEN** a valley is clicked with relief skeleton handles shown
- **THEN** the inspector shows its id, order, length, area drained, mouth and head elevations and the valley it joins, and the valley is highlighted

#### Scenario: Removing a valley

- **WHEN** "Remove valley" is used
- **THEN** the valley and its tributaries are gone after regeneration, the ground there stands at the height of the high ground around it, and the edit is logged
