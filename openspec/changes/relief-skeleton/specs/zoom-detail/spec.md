# Spec Delta

## MODIFIED Requirements

### Requirement: Detailed elevation agrees with the coast

Detailed elevation SHALL be the stored elevation, smoothly interpolated, plus what each level of detail adds, each addition fading in over about two levels rather than appearing at full size.

**Plains.** Outside the relief skeleton's domain, the added relief SHALL be further octaves of the terrain's noise, one more per level of detail, bounded at any point by a quarter of the elevation range among the stored cell's neighbours plus 20 m, each octave weighing less than half the one before.

**Mountains.** Inside the relief skeleton's domain, detailed elevation SHALL move from the interpolated stored elevation towards the skeleton's own elevation as the level rises, reaching it fully by level 3. So valleys, ridges, spurs and gullies are those of the skeleton at every level, and valley floors stay where the stored world puts them.

**Finer valleys.** From the level at which a stored valley's spacing exceeds about 40 screen pixels, finer tributaries SHALL be added. They are grown from the stored valleys' walls with the seed, carved the same way, and SHALL NOT be stored. Each SHALL join its parent at the parent's bed, rise upstream, and stop short of the ridge above it. At most two such generations SHALL be added.

**Finishing erosion.** From the level where a screen pixel covers about 150 m, water SHALL wear the skeleton's elevation as the mountain-lab experiment does: nine passes of drainage and stream-power wear, with valley floors held at their elevation. It SHALL be computed on a fixed grid, in overlapping blocks that are cross-faded where they meet, each block a deterministic function of the world and its position. It SHALL only lower ground.

**Blending.** The mountain and plains additions SHALL shift smoothly into each other at the skeleton domain's edge, without creases along stored cell lines.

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

#### Scenario: Plains are unchanged

- **WHEN** detailed elevation is sampled on ground outside the skeleton domain and away from its edge
- **THEN** it is exactly what it is without a skeleton

#### Scenario: New detail fades in

- **WHEN** detailed elevation at level 1 is compared with level 0 over a mountain range
- **THEN** the root-mean-square difference is at most 60% of the difference between level 3 and level 0

#### Scenario: The same valleys at every scale

- **WHEN** detailed elevation is sampled across a stored valley of order 2 or more at levels 3, 6 and 9
- **THEN** at each level the lowest sample across it lies within a floor's half-width of the valley's curve, and within 5% of the local relief of its bed

#### Scenario: Rivers run in valleys

- **WHEN** elevation is sampled across a mountain river of stream order 2 or more at level 4 or deeper
- **THEN** the ground at the river line is lower than the ground a valley's width away on either side

#### Scenario: Finer tributaries join their parent

- **WHEN** a tributary added by detail is followed downstream at a level where it shows
- **THEN** it ends on its parent's floor, at the parent's bed, and its bed rises upstream from there

#### Scenario: Erosion blocks meet without seams

- **WHEN** finishing erosion is sampled along a line crossing a block boundary, and along a parallel line through the middle of a block
- **THEN** the largest step between neighbouring samples on the first line is at most 1.5 times that on the second

#### Scenario: Valley floors survive erosion

- **WHEN** finishing erosion runs over a valley floor
- **THEN** the floor's elevation is unchanged

#### Scenario: Finer levels add less slope

- **WHEN** the mean slope of what each level adds over the level before is measured over a mountain range, for levels deeper than the one finishing erosion starts at plus two
- **THEN** each such level adds less slope than the level before it, and on plains every level from 2 on adds less slope than the one before

#### Scenario: Valleys cut but do not drown

- **WHEN** a valley is carved through low ground near the coast
- **THEN** no carved land sample falls below 1 m

#### Scenario: Stored valleys are calm

- **WHEN** the relief added at the level of detail of zoom 9 is compared on mountainous ground between points on skeleton valley floors and points on ridges
- **THEN** its root-mean-square on the floors is at most half that on the ridges

#### Scenario: Glaciated valleys are troughs

- **WHEN** elevation is sampled across a skeleton valley of order 2 or more whose bed lies above the snowline less 700 m, at level 4 or deeper, with glaciation on
- **THEN** the valley is at least half as wide again as with glaciation at 0, and the ground a third of the way out from its axis rises by at most 15% of what it rises at its edge

#### Scenario: No valley at the stored scale

- **WHEN** elevation is sampled at level 0
- **THEN** it is the interpolated stored elevation, with no skeleton elevation, finer tributary or finishing erosion added

#### Scenario: Same answer on every thread

- **WHEN** detailed mountain elevation, with finer tributaries and finishing erosion, is asked for at one position and level on the main thread and in the tile worker
- **THEN** both return the same value
