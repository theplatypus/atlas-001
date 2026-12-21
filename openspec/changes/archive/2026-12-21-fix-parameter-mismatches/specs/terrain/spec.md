## MODIFIED Requirements

### Requirement: Land above the sea, sea below it

The height stage SHALL produce an elevation field in metres at the world's resolution, on the same grid as the land mask, within the maximum elevation. The ocean basins SHALL lie within the maximum depth; trenches SHALL be free to go below it, by at most "trench depth". Every land cell of the land mask SHALL be above sea level (0 m). Every other cell SHALL be at or below sea level, except the islands the height raises out of the sea. This elevation SHALL be what decides land and sea for every stage after the height.

#### Scenario: Limits are respected

- **WHEN** a world is generated
- **THEN** no elevation exceeds the maximum elevation, and no depth exceeds the maximum depth except in a trench, where it exceeds it by at most the trench depth

#### Scenario: The plan is kept

- **WHEN** a world is generated, with "Volcanic islands" on and off and "Coastal islands" at 0 and at 1
- **THEN** every land mask cell is above 0 m, and every cell above 0 m is a land mask cell or an island cell
