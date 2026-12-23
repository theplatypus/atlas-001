# Spec Delta

## ADDED Requirements

### Requirement: Alluvial fill at close zoom

Where the height stage stored sediment, detailed elevation SHALL not fall below the alluvial surface: the stored elevation, smoothly interpolated, where the sediment is, fading to nothing over one stored cell beyond it. Only water SHALL cut into it: the valleys and channels of the rivers, and the beds of lakes, as deep as they are on other ground. On that surface the detail added by each level SHALL be damped in proportion to the sediment's thickness, reaching no more than a tenth of its usual amplitude where the sediment is 50 m thick or more, so filled basins, alluvial floors and fans stay smooth at every level. Inside the skeleton's domain, a valley floor filled with sediment SHALL keep its filled level rather than the skeleton's bed, with the valley's inner channel cut into it: that level is then the valley's bed at close zoom. Where no sediment is stored, detail SHALL be unchanged.

#### Scenario: Filled floors stay flat

- **WHEN** a valley floor with at least 50 m of sediment is sampled at level 8 over a 2 km square clear of river valleys, inner channels and lakes
- **THEN** the spread of its samples about the stored elevation, smoothly interpolated, is at most a fifth of that spread over the same square with deposition at 0

#### Scenario: Never below the fill

- **WHEN** elevation is sampled at any level on cells whose sediment is at least 10 m, clear of river valleys, inner channels and lakes
- **THEN** no sample lies below the interpolated alluvial surface by more than 1 m

#### Scenario: Rivers still cut the fill

- **WHEN** elevation is sampled at level 6 across rivers of stream order 2 or more that run over at least 10 m of sediment, inside and outside the skeleton's domain
- **THEN** the ground at the river line is lower than the alluvial surface there, and lower than the filled ground beside its valley or channel

#### Scenario: No sediment, no change

- **WHEN** a world is generated with deposition at 0
- **THEN** detailed elevation is identical, at every level, to the one without the setting
