# Spec Delta

## ADDED Requirements

### Requirement: Alluvial fill at close zoom

Where the height stage stored sediment, detailed elevation SHALL never fall below the alluvial surface: the stored elevation, smoothly interpolated, where the sediment is, fading to nothing over one stored cell beyond it. On that surface the detail added by each level SHALL be damped in proportion to the sediment's thickness, reaching no more than a tenth of its usual amplitude where the sediment is 50 m thick or more, so filled basins, alluvial floors and fans stay smooth at every level. Inside the skeleton's domain, a valley floor filled with sediment SHALL keep its filled level rather than the skeleton's bed. Where no sediment is stored, detail SHALL be unchanged.

#### Scenario: Filled floors stay flat

- **WHEN** a valley floor with at least 50 m of sediment is sampled at level 8 over a 2 km square
- **THEN** the spread of its samples is at most a fifth of the spread of the same square with deposition at 0

#### Scenario: Never below the fill

- **WHEN** elevation is sampled at any level on cells whose sediment is at least 10 m
- **THEN** no sample lies below the interpolated alluvial surface by more than 1 m

#### Scenario: No sediment, no change

- **WHEN** a world is generated with deposition at 0
- **THEN** detailed elevation is identical, at every level, to the one without the setting
