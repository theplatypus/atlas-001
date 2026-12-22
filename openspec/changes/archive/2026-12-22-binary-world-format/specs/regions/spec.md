## MODIFIED Requirements

### Requirement: Well-spread control points

The control points stage SHALL place a deterministic, well-spread set of points inside the world, keeping a border margin, with the count and spacing derived from the extent by default. A `sampler` parameter SHALL choose how: `poisson`, the default for new worlds, or `dart`, minimum-distance dart throwing as before. The Poisson-disc sampler SHALL keep adding points around those already placed until no more are found to fit at the spacing, then keep a seeded subset of `count` points if it placed more. It SHALL place `count` points whatever the size of the world, unless a minimum spacing larger than the default leaves no room for them; a smaller minimum spacing SHALL change nothing. On a planet, latitudes SHALL be drawn by their sine and distances measured along the surface, so points spread evenly over the sphere, and the default spacing SHALL follow from the sphere's area rather than the extent's area in square degrees. A world saved without the `sampler` parameter SHALL load with `dart`, so its control points, its regions and every edit naming a point stay as they were when it regenerates.

#### Scenario: Points keep their distance

- **WHEN** control points are generated
- **THEN** no two are closer than the minimum spacing and all lie inside the extent less the margin

#### Scenario: The count asked for

- **WHEN** the region, continent and planet presets are generated with the default sampler from seeds `bench-1`, `bench-2` and `bench-3`
- **THEN** each has exactly the count its preset asks for: 180, 720 and 4,000 points

#### Scenario: Custom sizes and tight spacings

- **WHEN** worlds from 5 by 5 to 359 by 170 degrees ask for 4 to 2,000 points, and a planet asks for a minimum spacing of 0.1
- **THEN** each has exactly the count it asks for, and the planet is placed as with no minimum spacing

#### Scenario: No large gaps

- **WHEN** control points are generated with the default sampler at the default spacing
- **THEN** every place in the extent less the margin lies within twice the spacing of a control point

#### Scenario: Even over the sphere

- **WHEN** a planet's control points are generated with the default sampler
- **THEN** each of six latitude bands of equal surface area holds between 15% and 18.5% of the points

#### Scenario: A world saved before the Poisson-disc sampler

- **WHEN** a world saved without the `sampler` parameter, with a moved control point, is loaded and its control points regenerated
- **THEN** it has the same control point identifiers and positions as when it was saved, and the moved point is where it was moved
