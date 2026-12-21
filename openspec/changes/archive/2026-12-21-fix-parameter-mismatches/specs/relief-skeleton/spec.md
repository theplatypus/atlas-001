## MODIFIED Requirements

### Requirement: Valleys follow the grain of the range

Across a collision belt, trunk valleys SHALL tend to run along the belt and their tributaries across it, as in folded ranges. "Strike alignment" (default 0.2, range 0-1) SHALL set how strongly the belt's direction steers the valleys; at 0 the drainage SHALL ignore the belt's direction.

#### Scenario: Long valleys run along the belt

- **WHEN** the valley length inside a long collision belt is split by the angle of each segment to the belt's direction, at strike alignment 0.5 and 0
- **THEN** valleys of the highest two orders have a larger share of their length within 30 degrees of the belt's direction at 0.5 than at 0

#### Scenario: Tributaries cut across

- **WHEN** the same measure is taken for first-order valleys at strike alignment 0.5
- **THEN** more of their length lies within 30 degrees of the belt's normal than within 30 degrees of its direction
