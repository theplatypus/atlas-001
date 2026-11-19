# Spec Delta

## ADDED Requirements

### Requirement: Interaction on raised, tilted ground

With 3D relief on, the following SHALL act on the point of raised ground under the cursor, the place the user sees, not the point of the flat map beneath it:

- clicking and hovering;
- dragging handles;
- dropping and dragging the pin;
- the ruler.

Everything else about them SHALL be as on the flat map, at any tilt and rotation. If the cursor is over sky beyond the horizon, a click SHALL select nothing and leave the pin and the ruler as they were.

#### Scenario: Selecting a region on a mountainside

- **WHEN** with 3D relief on and the map tilted, a region on a raised mountainside is clicked
- **THEN** that region is selected, not the region of the flat point behind it

#### Scenario: A pin on a summit

- **WHEN** with 3D relief on the pin is dropped on a raised summit
- **THEN** the details describe the summit, with the elevation of the ground under the cursor

#### Scenario: Dragging a control point on tilted ground

- **WHEN** with 3D relief on and the map tilted, a control point is dragged and released
- **THEN** the point lands where it was released on the ground, and one edit is recorded

#### Scenario: Measuring across a valley

- **WHEN** with 3D relief on two points either side of a valley are clicked with the ruler
- **THEN** the label shows their great-circle distance, as it would on the flat map

#### Scenario: Clicking the sky

- **WHEN** with the map tilted far enough to show the sky, the sky is clicked, then right-clicked
- **THEN** nothing is selected and no pin is dropped
