# Spec Delta

## MODIFIED Requirements

### Requirement: Flow routing

The flow stage SHALL fill depressions (priority flood with a small gradient so filled basins still drain), give each land cell a single downhill neighbour (D8, steepest descent per unit distance) and accumulate upstream cell counts. Before routing, it SHALL burn the relief skeleton's valleys into the surface it routes over: every stored cell a valley's curve crosses SHALL be lowered to the valley's bed there, if that is lower, so that water in mountains runs down the skeleton's valleys rather than across them. Burning SHALL change only the routing, never the stored elevation. The world border SHALL optionally act as an outlet.

#### Scenario: Water always drains

- **WHEN** flow is routed
- **THEN** every land cell's path reaches the sea or the border

#### Scenario: Water follows the valleys

- **WHEN** the stored cells crossed by a skeleton valley draining at least 20 stored cells are followed downstream
- **THEN** at least 90% of them drain to a cell that the same valley or its parent crosses
