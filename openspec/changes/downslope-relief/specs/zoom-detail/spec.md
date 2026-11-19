# Spec Delta

## MODIFIED Requirements

### Requirement: Detailed elevation agrees with the coast

Detailed elevation SHALL be the stored elevation, smoothly interpolated, plus further octaves of the terrain's noise, one more per level of detail, each fading in over two levels rather than appearing at full size.

**Plains.** On plains the added relief SHALL be bounded at any point by a quarter of the elevation range among the stored cell's neighbours plus 20 m, and each octave SHALL weigh less than half the one before.

**Mountains.** On mountainous ground the added relief SHALL be sized by how far the ground stands above the lowland around it, so that a high range gets hundreds to thousands of metres of relief within a stored cell, never more than that height. Octaves whose wavelength is at least about a kilometre SHALL each weigh more than half the one before, so slopes steepen as one zooms in. Octaves finer than that SHALL weigh less than half the one before, so the slope they add converges as levels are added. The added relief SHALL lean towards ridges, be rougher on high ground than on valley floors, and shift smoothly from plains to mountains, without creases along stored cell lines.

**Downslope.** Where mountainous ground slopes at the stored scale, the broadest octaves of the added relief SHALL be elongated along the stored ground's downslope direction, so its ridges and valleys run down from the high ground rather than forming even bumps, each finer octave elongated less and octaves finer than a few kilometres not at all. The elongation SHALL fade out where the stored ground is flat - summits, plateaus, saddles - and on plains, and SHALL follow the slope's direction continuously, without seams or creases where that direction turns, including across the stored ground's crest and valley lines. It SHALL change the shape of the relief, not its amount.

**Valleys.** Past level 0, detailed elevation SHALL be carved along the world's stored river lines into valleys that are wider and deeper the higher the river's stream order - V-shaped for small streams, flat-floored for large rivers - and deeper where the relief is larger, with the added relief calmed on valley floors. Carving SHALL fade in over the first levels of detail and SHALL never take the ground below 30% of its uncarved height.

**Coast and stored values.** Elevation SHALL be at least 1 m wherever the detailed land/sea function says land and below 0 wherever it says sea, at the same level. At level 0 it SHALL equal the stored elevation at stored cell centres, except at the few coastal cells where locking it to the coast raises it to 1 m or lowers it below 0.

#### Scenario: No land below the sea

- **WHEN** elevation and land/sea are sampled together at any level
- **THEN** every land sample is at least 1 m high and every sea sample is below 0

#### Scenario: Plains stay plains

- **WHEN** detail is added over a coastal plain and over a mountain range
- **THEN** the added relief over the plain is much smaller than over the range

#### Scenario: Mountains have mountain slopes

- **WHEN** detailed elevation is sampled at the level of detail of zoom 11 over a 16 km square around the highest stored cell of a world whose highest range stands above 3,000 m
- **THEN** the median slope is at least 20% and the square holds at least 800 m of relief

#### Scenario: Plains keep gentle slopes

- **WHEN** the same measure is taken over a lowland plain below 200 m, away from rivers
- **THEN** the median slope stays under 5%

#### Scenario: Finer levels add less slope

- **WHEN** the mean slope of what each level adds over the level before is measured over a mountain range, for levels whose octave is finer than a kilometre
- **THEN** each such level adds less slope than the level before it, and on plains every level from 2 on adds less slope than the one before

#### Scenario: Ridges run downslope

- **WHEN** the relief added at the level of detail of zoom 9 is measured over the flanks of the highest range, where the stored ground slopes clearly
- **THEN** it varies at least 1.8 times as much across the downslope direction as along it

#### Scenario: No orientation on flat ground

- **WHEN** the same measure is taken over a range's broad summit or plateau, where the stored ground is flat, and over plains
- **THEN** the relief varies about as much in every direction, and plains are exactly as they were

#### Scenario: No crease where the slope turns

- **WHEN** detailed elevation is sampled across a crest or valley line of the stored ground, where the downslope direction turns round
- **THEN** its second difference shrinks as the square of the step, as it does elsewhere, showing no crease

#### Scenario: New detail fades in

- **WHEN** detailed elevation at level 1 is compared with level 0 over a mountain range, away from rivers
- **THEN** the root-mean-square difference is at most 60% of what the first octave adds at full weight

#### Scenario: Rivers run in valleys

- **WHEN** elevation is sampled across a stored river of stream order 2 or more at level 4 or deeper
- **THEN** the ground at the river line is lower than the ground a valley's width away on either side

#### Scenario: Valleys cut but do not drown

- **WHEN** a valley is carved through low ground near the coast
- **THEN** no carved land sample falls below 30% of its uncarved height, nor below 1 m

#### Scenario: No valley at the stored scale

- **WHEN** elevation is sampled at level 0
- **THEN** it is the same as without river carving
