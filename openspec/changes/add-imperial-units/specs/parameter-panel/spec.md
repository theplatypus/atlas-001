# Spec Delta

## MODIFIED Requirements

### Requirement: Number parameters as sliders

Every number parameter SHALL be shown as a slider over its declared range beside a number field, with its unit in the chosen units, and the slider SHALL mark the parameter's default. A parameter declared on a logarithmic scale SHALL move geometrically along its slider. Moving the slider SHALL show the value as it moves and SHALL change the parameter only when the slider is released or moved by a key press, so that a drag regenerates once. A value typed in the number field SHALL be read as the interface's language writes numbers, and in the units shown, and SHALL take effect when confirmed, clamped to the range and rounded to the step. In imperial units, a parameter whose unit changes SHALL have a step that is round in the unit shown and no coarser than its metric step, on multiples of which its slider and its field land, besides the two ends of its range. Confirming a field that was not edited SHALL leave the parameter as it was. In French, a point SHALL be read as a decimal sign as a comma is. Something that is not a number SHALL leave the parameter as it was.

#### Scenario: A drag regenerates once

- **WHEN** auto-regeneration is on and the max elevation slider is dragged across its range and released
- **THEN** the pipeline runs once, with the value at release

#### Scenario: A typed value outside the range

- **WHEN** 50 000 is typed into the max elevation field and confirmed
- **THEN** the parameter becomes the top of its range and the slider sits at its end

#### Scenario: A logarithmic slider

- **WHEN** the control point count slider is set halfway along its track
- **THEN** the count is near the geometric middle of its range, not the arithmetic one

#### Scenario: The default is marked

- **WHEN** a number parameter's slider is shown
- **THEN** a mark under its track shows where the default lies

#### Scenario: A decimal comma

- **WHEN** the interface is in French and "23,4" is typed in the axial tilt field and confirmed
- **THEN** the axial tilt is 23.4 degrees, and the field shows "23,4"

#### Scenario: Not a number

- **WHEN** "abc" is typed in a number field and confirmed
- **THEN** the field shows the value it had, and nothing regenerates

#### Scenario: Typed in feet

- **WHEN** units are imperial and 10,000 is typed in the max elevation field and confirmed
- **THEN** the field shows 10,000 ft, and the parameter is 3,048 m

#### Scenario: Slid in feet

- **WHEN** units are imperial and the max elevation slider is moved
- **THEN** every value it shows between its two ends is a multiple of 200 ft

#### Scenario: A field left as it was

- **WHEN** units are imperial, the max elevation is its default of 7,000 m, and its field, which shows 22,966 ft, is entered and confirmed unedited
- **THEN** the parameter is still 7,000 m, is not marked as changed, and nothing regenerates
