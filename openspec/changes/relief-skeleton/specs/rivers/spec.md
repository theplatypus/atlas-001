# Spec Delta

## MODIFIED Requirements

### Requirement: Smooth, meandering lines

River lines SHALL be smoothed along whole stems - reaches joined through each confluence along the biggest inflow, the cell staircase straightened to within half a cell, corner-cut, and cut back into reaches where the nodes land on the curve - so rivers do not kink at confluences. Where a reach runs down a relief skeleton valley, its line SHALL instead be that valley's inner channel, from where it enters the valley to where it leaves, with no meander added. Elsewhere, meanders SHALL scale with the river's size and advance unevenly. Lines SHALL be simplified and rounded for storage.

#### Scenario: Bigger rivers meander more

- **WHEN** sinuosity with and without meanders is compared on rivers outside the skeleton domain
- **THEN** larger rivers gain more than small streams, and no stream runs dead straight

#### Scenario: Mountain rivers keep to their valley floor

- **WHEN** a river reach inside the skeleton domain that runs down a skeleton valley is sampled along its line
- **THEN** every point lies within the valley's floor half-width of the valley's curve

#### Scenario: Rivers leave the mountains without a jump

- **WHEN** a river runs from a skeleton valley onto the plains
- **THEN** its line is continuous where it leaves the valley, with no segment longer than a stored cell
