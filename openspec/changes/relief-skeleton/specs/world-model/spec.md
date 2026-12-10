# Spec Delta

## MODIFIED Requirements

### Requirement: Stable identifiers

Every entity SHALL have an identifier derived from what it is, never from its position in an array:

- generated control points `cp_g####`, reproducible from the seed, and hand-added control points `cp_m####`;
- generated hotspots `hs_g####`, reproducible from the seed, and hand-added hotspots `hs_m####`;
- regions `rg_*`, derived from their control point;
- adjacency edges `adj_*`;
- plates, from their seed region;
- relief skeleton anchors `sk_*`, from the seeded skeleton point a valley anchor stands on, or the pair of points a ridge anchor stands between;
- valleys `vl_*`, from their first anchor above the mouth;
- ridges `rd_*`, from their first anchor;
- river nodes, from their grid cell;
- lakes, from the cell they drain through.

#### Scenario: Regenerating keeps identities

- **WHEN** the same world is regenerated from the same seed and edits
- **THEN** every region, plate, hotspot, skeleton anchor, valley, ridge, river node and lake keeps the identifier it had
