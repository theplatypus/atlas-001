# Spec Delta

## MODIFIED Requirements

### Requirement: Detailed land and sea

Land and sea at a level of detail SHALL come from the stored land potential, combined with the islands of every origin, smoothly interpolated, plus further octaves of the coast's own detail noise, each half the amplitude of the one before. At level 0, every stored cell centre SHALL be land or sea exactly as in the stored land, which is where the stored elevation is above 0 m. At any level, the detailed coast SHALL lie within one stored cell of the stored coast.

#### Scenario: Level 0 agrees with the stored mask

- **WHEN** land and sea are evaluated at level 0 at every stored cell centre
- **THEN** a centre is land exactly where the stored elevation is above 0 m

#### Scenario: The coast grows finer, not elsewhere

- **WHEN** the coast is traced at levels 0, 4 and 8 over the same stretch
- **THEN** each finer coast has more length and smaller features, and every point of it lies within one stored cell of the stored coast

#### Scenario: Islands at close zoom

- **WHEN** a hotspot, arc or coastal island is viewed at level 8
- **THEN** it is land surrounded by sea, its detailed elevation at least 1 m everywhere on it
