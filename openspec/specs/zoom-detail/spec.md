# zoom-detail Specification

## Purpose

Lets the world be looked at closer than it is stored: deterministic, never-serialized refinement of land and sea, elevation and region borders by level of detail, consistent with the stored world and between layers.

## Requirements

### Requirement: Detail is computed, never stored

Detail beyond the stored world SHALL be a deterministic function of the world (its seed, parameters, stored fields and geometries), the position and the level of detail. It SHALL NOT be written into the world or its saved document, and the same world, position and level SHALL always give the same value, on any thread and in any map tile.

#### Scenario: Nothing new is saved

- **WHEN** a world is explored at close zoom and then exported
- **THEN** the exported document is identical to one exported without zooming

#### Scenario: Same answer everywhere

- **WHEN** detailed elevation is asked for at one position and level on the main thread and in the tile worker
- **THEN** both return the same value

### Requirement: Level of detail follows zoom

The level of detail SHALL be 0 at zooms where a stored grid cell spans at most 8 screen pixels, where the map SHALL be drawn exactly from the stored world, and SHALL increase by one per zoom level beyond. No detail SHALL be added beyond zoom 18. The threshold SHALL follow the world's cell size, so it is the same for every world size and resolution in pixels per cell.

#### Scenario: Far zoom is unchanged

- **WHEN** the whole world is in view
- **THEN** coast, relief and borders are drawn from the stored world as before this change

#### Scenario: Detail stops at zoom 18

- **WHEN** the map is zoomed from 18 to 20
- **THEN** the shapes are magnified and no new detail appears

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

### Requirement: Detailed elevation agrees with the coast

Detailed elevation SHALL be the stored elevation, smoothly interpolated, plus what each level of detail adds, each addition fading in over about two levels rather than appearing at full size.

**Plains.** Outside the relief skeleton's domain, the added relief SHALL be further octaves of the terrain's noise, one more per level of detail, bounded at any point by a quarter of the elevation range among the stored cell's neighbours plus 20 m, each octave weighing less than half the one before.

**Mountains.** Inside the relief skeleton's domain, detailed elevation SHALL move from the interpolated stored elevation towards the skeleton's own elevation as the level rises, reaching it fully by level 3. So valleys, ridges, spurs and gullies are those of the skeleton at every level, and valley floors stay where the stored world puts them.

**Finer valleys.** Finer tributaries SHALL be added in generations. The spacing of a set of valleys is the area of the mountain ground they cross divided by their total length. The first generation SHALL be added from the level at which the stored valleys' spacing spans about 40 screen pixels, and each further generation from the level at which the spacing of the stored valleys and every coarser generation together spans about 40 screen pixels. Each generation is grown from the walls of the one before (the first from the stored valleys) with the seed, carved the same way, and SHALL NOT be stored. Each tributary SHALL join its parent at the parent's bed, rise upstream, and stop short of the ridge above it. No generation SHALL be added that would bring the spacing of all the valleys below 0.4 km, about twice the length of a real hillslope: finer drainage comes from finishing erosion alone. The number of generations therefore depends on the level and on the skeleton's spacing, not on a fixed count.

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

#### Scenario: Generations follow the level

- **WHEN** finer tributaries are listed at every level from the one where they first show to the deepest, on a region and on a continent
- **THEN** each generation first shows at the first level at which the spacing of the stored valleys and every coarser generation spans at least 40 screen pixels, and not before

#### Scenario: Finer valleys stop at the hillslope scale

- **WHEN** the spacing of the stored valleys and every generation of finer tributaries shown at the level of zoom 18 is measured over the mountain ground of a region and of a continent
- **THEN** it is at least 0.4 km, and the next generation the same rule would grow would bring it below 0.4 km

#### Scenario: Valley density grows with zoom

- **WHEN** detailed elevation is sampled every 4 screen pixels along straight lines in four directions through the calibration windows of the relief skeleton, at the levels of zooms 9 to 14, each low point at least 10 m below the ground on both sides is counted as a valley, and valley density is taken as π/2 times the valleys crossed per km
- **THEN** for each preset the median density never falls from one zoom to the next, at zoom 14 it is at least three times that at zoom 9, and at zoom 14 it is between 1.2 and 5 km per km²

#### Scenario: Mountain slopes like real ranges

- **WHEN** detailed elevation is sampled every 90 m at the level of zoom 13 over 10 km squares centred on the calibration windows of the relief skeleton, and slopes are taken from neighbouring samples
- **THEN** for each preset the median over the squares of the mean slope is between 22 and 35 degrees, at most 10 % of samples are steeper than 45 degrees, and at most 12 % are flatter than 5 degrees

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

- **WHEN** the mean slope of what each level adds over the level before is measured over a mountain range, for levels deeper than both the one finishing erosion starts at plus two and the one the last generation of finer tributaries starts at plus one (each generation adds about as much slope as the one before while they arrive)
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

### Requirement: Detailed region borders

A region border at a level of detail SHALL be its stored line with further, finer wiggles keyed by the pair of regions it separates, each level smaller than the one before, starting and ending at the stored border's ends. Both neighbouring regions SHALL see exactly the same detailed border, and no detailed border SHALL cross itself or another at any level. At level 0 it SHALL be the stored border.

#### Scenario: Neighbours share their detailed border

- **WHEN** the detailed borders of two adjacent regions are compared at level 6
- **THEN** their shared run is identical

#### Scenario: No crossings when zoomed in

- **WHEN** every border is detailed at the deepest level at border noise 1 and curvature 0.9
- **THEN** no region outline has crossing segments

### Requirement: Detailed rivers

At level 0 a river reach SHALL be its stored line. At each finer level it SHALL be its stored line, smoothed through the stored vertices, plus finer meanders keyed by the reach, each level's smaller than the one before. Each level's meanders SHALL fade in over about two levels. A detailed reach SHALL start and end on its nodes, except at a mouth into the sea or a lake, which moves to the detailed shore (see "Ends drawn where water meets water" in `rivers`).

- **Bounds.** A detailed reach SHALL stay within a quarter of its valley's half-width of its stored line. No detailed reach SHALL cross another reach, or itself, except where reaches meet at a node or where their stored lines already cross or touch.
- **Skeleton valleys.** Where a reach runs down a relief skeleton valley, its line SHALL be its stored line at every level. The added detail SHALL fade out over at most one stored cell before such a stretch, so the line stays continuous.
- **Valleys.** Outside the skeleton domain, valleys SHALL be carved along the detailed line of the same level the relief is taken at, not along the stored line. Each valley SHALL have a narrow inner channel along that line, deep enough that the line is the lowest ground across the valley floor.
- **Saved data.** Detailed rivers SHALL be computed, never stored.

#### Scenario: Level 0 is the stored line

- **WHEN** a reach is detailed at level 0
- **THEN** its points are exactly its stored line's

#### Scenario: No corners up close

- **WHEN** a reach outside the skeleton domain is detailed at level 6
- **THEN** no two consecutive segments of it turn by more than 30 degrees, except where its stored line folds back on itself or runs beside another river with no room to round the bend, and it passes within a tenth of a stored cell of every stored vertex

#### Scenario: Reaches keep to their nodes

- **WHEN** every reach is detailed at levels 3, 6 and 9
- **THEN** each starts and ends exactly on its nodes, except at sea and lake mouths and lake outflows

#### Scenario: Neighbouring tiles see the same river

- **WHEN** the same reach is detailed at level 8 for two adjacent tiles
- **THEN** the two lines are identical where both tiles show them

#### Scenario: No crossings

- **WHEN** every reach of a continent is detailed at level 9
- **THEN** no two reaches cross, and no reach crosses itself, that do not already cross or touch in the stored lines

#### Scenario: Mountain rivers stay on their channel

- **WHEN** a reach that runs down a skeleton valley is detailed at level 6
- **THEN** every point of it that lies on the stretch down the valley is a point of its stored line

#### Scenario: The river is the valley's lowest ground

- **WHEN** elevation is sampled at level 6 across a river outside the skeleton domain, on 20 cross-sections along it, each sampled every tenth of the valley's half-width
- **THEN** on at least 19 of them the sample on the river line is the lowest within the valley floor

#### Scenario: The valley follows the detailed river

- **WHEN** elevation is sampled at level 6 along a river's stored line where its detailed line has moved away from it by more than half a floor half-width
- **THEN** the ground on the detailed line is lower than the ground on the stored line

### Requirement: Detailed lakes

At level 0, each stored cell centre SHALL be in a lake exactly as in the stored lake field. At each finer level a lake's shore SHALL be the stored lake cells, smoothly interpolated, plus finer octaves of shore noise, each half the size of the one before. The detailed shore SHALL lie within one stored cell of the stored outline. A lake SHALL never cover ground that the detailed land/sea function calls sea at the same level.

Detailed elevation SHALL agree with each lake at the same level:

- inside it, at least 1 m below its water level;
- outside it and on land, at least 1 m above its water level within 200 m of its detailed shore.

So a lake's detailed shore is where the detailed elevation crosses its water level. Detailed lakes SHALL be computed, never stored.

#### Scenario: Level 0 agrees with the stored lakes

- **WHEN** lakes are evaluated at level 0 at every stored cell centre
- **THEN** each is in the lake the stored lake field gives, or in none where it gives none

#### Scenario: The shore grows finer near the stored one

- **WHEN** a lake's shore is traced at levels 2, 5 and 8
- **THEN** each finer shore is longer, and every point of it lies within one stored cell of the stored outline

#### Scenario: No step at the shore

- **WHEN** detailed elevation is sampled at level 6 on a grid of 50 m around a lake
- **THEN** every sample inside the lake is at least 1 m below its level, and every land sample outside it within 200 m of its shore is at least 1 m above it

#### Scenario: Islands stay ground

- **WHEN** a lake with an island in its stored outline is evaluated at level 4
- **THEN** the island's stored cell centres are outside the lake

#### Scenario: Lakes on land only

- **WHEN** lakes and land are sampled together at any level
- **THEN** no sample is both in a lake and at sea

### Requirement: Detailed sea ice

At level 0 sea ice SHALL be as stored. At each finer level, sea ice SHALL be traced from the stored ice cover, smoothly interpolated, cut along the detailed land potential of the same level. It SHALL never cover detailed land, SHALL meet the detailed shore without a gap where it reaches the coast, and its edge against open water SHALL lie within one stored cell of the stored edge. Detailed sea ice SHALL be computed, never stored.

#### Scenario: No ice on a detailed headland

- **WHEN** sea ice is traced at level 8 along an icy coast
- **THEN** no point of the ice lies on land at level 8

#### Scenario: Ice meets the shore

- **WHEN** sea ice reaches the coast at level 8
- **THEN** its edge along the coast lies within a tenth of a lattice step of the detailed shore drawn in the same tile

#### Scenario: The ice edge stays near the stored one

- **WHEN** sea ice is traced at levels 3 and 8
- **THEN** every point of its edge against open water lies within one stored cell of the stored sea-ice edge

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

### Requirement: Detail on the planet's grid

On a planet, detailed land, sea and elevation SHALL be interpolated from the planet's grid smoothly across the antimeridian, the edges between faces of the grid and the poles, and the level of detail SHALL follow the grid's nominal cell size, a quarter of a degree of arc at the default resolution. At level 0 the rules for bounded worlds SHALL hold at every stored cell centre of the planet.

#### Scenario: No seam at a face edge

- **WHEN** detailed elevation is sampled at level 6 along a line crossing an edge between two faces of a planet's grid, every 100 m
- **THEN** no step between consecutive samples is more than twice the largest step within 5 km either side of the edge

#### Scenario: Level 0 at the poles

- **WHEN** land and sea are evaluated at level 0 at every stored cell centre within 5 degrees of a pole
- **THEN** they match the stored land mask plus the islands everywhere
