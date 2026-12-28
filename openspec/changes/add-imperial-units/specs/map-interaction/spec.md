# Spec Delta

## MODIFIED Requirements

### Requirement: Ruler

A ruler button beside the zoom buttons SHALL, while on, measure instead of select: the first click sets a start, the distance follows the cursor, the second click fixes the end and a third starts a new measure. It SHALL show the great-circle distance on an Earth-sized world in the chosen units (in metric, metres below 1 km, one decimal below 100 km, whole kilometres above; in imperial, feet below 1 mile, one decimal below 100 miles, whole miles above) and draw the great-circle arc, continuous across the antimeridian, with both ends marked. Handles SHALL not drag while it is on, and Escape or the button SHALL put it away.

#### Scenario: Measuring

- **WHEN** two points are clicked with the ruler on
- **THEN** the label shows their great-circle distance within 1%, both ends are marked, and nothing is selected

#### Scenario: Measuring in miles

- **WHEN** units are imperial and two points 1,000 km apart are clicked with the ruler on
- **THEN** the label reads "621 mi" in English, and changing to metric makes it read "1,000 km" without measuring again
