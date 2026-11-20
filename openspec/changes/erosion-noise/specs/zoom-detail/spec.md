# Spec Delta

## MODIFIED Requirements

### Requirement: Detailed elevation agrees with the coast

Detailed elevation SHALL be the stored elevation, smoothly interpolated, plus further octaves of the terrain's noise, one more per level of detail, each fading in over two levels rather than appearing at full size.

**Plains.** On plains the added relief SHALL be bounded at any point by a quarter of the elevation range among the stored cell's neighbours plus 20 m, and each octave SHALL weigh less than half the one before.

**Mountains.** On mountainous ground the added relief SHALL be sized by how far the ground stands above the lowland around it, so that a high range gets hundreds to thousands of metres of relief within a stored cell, never more than that height. Octaves whose wavelength is at least about a kilometre SHALL each weigh more than half the one before, so slopes steepen as one zooms in. Octaves finer than that SHALL weigh less than half the one before, so the slope they add converges as levels are added. The added relief SHALL lean towards ridges, be rougher on high ground than on valley floors, and shift smoothly from plains to mountains, without creases along stored cell lines.

**Gullies.** On mountainous ground, a band of the added relief's octaves, from a few kilometres down to a few hundred metres in wavelength, SHALL form gullies: ridges and furrows running down the slope of everything coarser beneath them - the stored ground and the octaves before, gullies included - so smaller gullies run down the sides of larger ridges and the pattern branches rather than running in parallel. Gullies SHALL be the stronger the steeper that coarser surface, SHALL fade out where it is flat, and SHALL turn with its slope continuously, without seams or creases. They SHALL change the shape of the relief, not its bound, and SHALL leave plains exactly as they are.

**Stored valleys.** On mountainous ground the added relief SHALL be calmer where the stored ground lies below its neighbours, in the valleys the stored erosion cut, than on the stored ridges between them, shifting smoothly from one to the other.

**Valleys.** Past level 0, detailed elevation SHALL be carved along the world's stored river lines into valleys that are wider and deeper the higher the river's stream order - V-shaped for small streams, flat-floored for large rivers - and deeper where the relief is larger, with the added relief calmed on valley floors. Where glaciers ran - glaciation on, and the valley floor within reach of the snowline - a valley SHALL instead be a trough: wider, with a broad flat floor and steep walls, shifting smoothly from the river's shape as the floor falls further below the snowline. Carving SHALL fade in over the first levels of detail and SHALL never take the ground below 30% of its uncarved height.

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

#### Scenario: Gullies run downslope

- **WHEN** the relief the gully octaves add at the level of detail of zoom 11 is measured over the flanks of the highest range, where the surface beneath them slopes clearly
- **THEN** it varies at least 1.5 times as much across that surface's downslope direction as along it

#### Scenario: Gullies branch

- **WHEN** the downslope direction of the surface beneath the finest gully octave is compared with the stored ground's downslope direction over the same flanks
- **THEN** in at least a quarter of places they differ by more than 30 degrees

#### Scenario: Stored valleys are calm

- **WHEN** the relief added at the level of detail of zoom 9 is compared, on mountainous ground away from stored rivers, between places where the stored ground lies well below its neighbours and places where it stands well above them
- **THEN** its root-mean-square in the stored valleys is at most half that on the stored ridges

#### Scenario: Gullies leave no crease

- **WHEN** detailed elevation is sampled with ever smaller steps on mountain flanks, on stored summits and across stored crest and valley lines
- **THEN** its second difference shrinks as the square of the step everywhere

#### Scenario: Plains are unchanged

- **WHEN** detailed elevation is sampled on ground the mountain field leaves at 0
- **THEN** it is exactly what it was before gullies

#### Scenario: New detail fades in

- **WHEN** detailed elevation at level 1 is compared with level 0 over a mountain range, away from rivers
- **THEN** the root-mean-square difference is at most 60% of what the first octave adds at full weight

#### Scenario: Rivers run in valleys

- **WHEN** elevation is sampled across a stored river of stream order 2 or more at level 4 or deeper
- **THEN** the ground at the river line is lower than the ground a valley's width away on either side

#### Scenario: Glaciated valleys are troughs

- **WHEN** elevation is sampled across a stored river of stream order 2 or more whose floor lies above the snowline less 700 m, at level 4 or deeper, with glaciation on
- **THEN** the valley is at least half as wide again as a river valley of the same order, and the ground a third of the way out from its axis rises by at most 15% of what it rises at its edge

#### Scenario: Valleys cut but do not drown

- **WHEN** a valley is carved through low ground near the coast
- **THEN** no carved land sample falls below 30% of its uncarved height, nor below 1 m

#### Scenario: No valley at the stored scale

- **WHEN** elevation is sampled at level 0
- **THEN** it is the same as without river carving
