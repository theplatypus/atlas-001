# Map drawing

## In the real world

No map shows the world as it is. A coastline measured with a shorter ruler comes out longer, because the ruler follows more of its bays and capes: Lewis Fry Richardson noticed that Portugal and Spain reported their shared border as 987 km and 1,214 km ([Coastline paradox](https://en.wikipedia.org/wiki/Coastline_paradox)). There is detail at every scale, and a map can only hold a little of it. Deciding which, and how to draw it, is [cartographic generalisation](https://en.wikipedia.org/wiki/Cartographic_generalization).

Cartographers have catalogued its operations since Eduard Imhof's study of city plans in 1937. The ones that matter for lines are:

- **Selection**: leaving whole features out, such as all but the largest islands on a world map.
- **Simplification**: removing vertices from lines and area boundaries while keeping their shape.
- **Smoothing**: making a line look simpler by rounding away small kinks, which may take more vertices than the original. Simplification tends to make a curved line look angular; smoothing does the opposite.

The same world is therefore drawn differently at each scale. [Natural Earth](https://www.naturalearthdata.com/), a public-domain map dataset, publishes its linework three times, generalised for scales of 1:10 million, 1:50 million and 1:110 million.

The classic simplification method is the [Ramer–Douglas–Peucker algorithm](https://en.wikipedia.org/wiki/Ramer%E2%80%93Douglas%E2%80%93Peucker_algorithm), published by Urs Ramer in 1972 and by David Douglas and Thomas Peucker in 1973, and still the most common. It takes a **tolerance**, a distance. Keep the two ends of the line and draw a straight segment between them. Find the point farthest from it: if it is within the tolerance, every point in between can go; if not, keep that point and repeat on the two halves. Every point it drops lies within the tolerance of the segment that replaced it.

![A jagged line of 24 points, with its Douglas–Peucker simplification of 8 points running through a shaded band as wide as the tolerance on either side](img/simplification.svg 'Douglas–Peucker simplification: every point dropped lies within the tolerance of the simplified line.')

Other methods judge points differently. [Visvalingam–Whyatt](https://en.wikipedia.org/wiki/Visvalingam%E2%80%93Whyatt_algorithm) drops first the point whose triangle with its two neighbours has the smallest area, so the least significant wiggles go first, though it cannot tell a sharp spike that matters from a shallow one. For smoothing, George Chaikin's corner cutting ([Chaikin 1974](https://doi.org/10.1016/0146-664X%2874%2990028-8)) replaces each segment by two points a quarter and three quarters of the way along it. Repeated, it rounds every corner, and the line converges to a smooth curve, a quadratic B-spline.

Lines on a generated map start as values on a grid, and [marching squares](https://en.wikipedia.org/wiki/Marching_squares) is the standard way to trace where a field crosses a value: each square of four samples is matched to one of sixteen cases, and the crossing is placed along each edge by interpolation. Traced at a series of heights, the shapes stack into [hypsometric tints](https://en.wikipedia.org/wiki/Hypsometric_tints), the banded colours of a printed relief map.

### Further reading

- [Natural Earth features](https://www.naturalearthdata.com/features/), the same world generalised for three scales.
- [Level of detail](https://en.wikipedia.org/wiki/Level_of_detail_%28computer_graphics%29), the same trade-off between detail and cost in 3D graphics.
- [Subdivision surface](https://en.wikipedia.org/wiki/Subdivision_surface), corner cutting generalised from curves to surfaces.

## How the generator does it

The world is computed on a grid. The map is drawn from vector shapes made by five stages, each with its own detail settings, all gathered on this page.

**The stages, in pipeline order.**

1. **Voronoi regions** bows each region border into a curve, a cubic Bézier sampled at a set number of points, and lays an optional wiggle on it.
2. **Coastline** traces the land with marching squares, from the smooth field the land mask was cut from rather than from the mask's blocks, so the shore falls between cells as a curve and not a staircase. Land and water are traced from the same values, then simplified.
3. **Relief** traces the ground above each of a fixed series of heights, closer together low down, as stacked shapes for banded relief. Hill shading stays raster.
4. **Rivers** start as paths from cell to cell. Each path is first straightened to within half a cell, which removes the staircase of single-cell steps and keeps the real turns. Chaikin passes then round the turns, meanders are added, and the result is simplified. Where a river runs down a valley of the relief skeleton it is drawn along that valley's channel instead, simplified to a fifth of the valley floor's half-width and not meandered.
5. **Biome map** blurs each biome into a score, the share of the land nearby, and traces where it ties with the strongest other biome, so the categories of the biome field become rounded shapes that meet without gaps.

**Simplification.** Every stage that traces uses Douglas–Peucker with fixed anchors: a point where a shape meets or leaves the edge of the world, or turns a corner of it, is always kept, so simplifying never pulls a shape off the edge it was closed along. Tolerances are given in grid cells and turned into degrees with the larger of a cell's width and height, so a setting means the same thing relative to the grid at any [resolution](#height.resolution). Stored coordinates are then rounded to five decimal places, about a metre at the equator, dropping any point that falls onto its neighbour.

**The Detail preset.** The topic opens with a single Detail control, Fine, Standard or Coarse, that writes a set of ordinary stage parameters in one go: the simplification of coast, relief, biome shapes and rivers, the river smoothing passes and the region border points. It also sets how finely contour lines are simplified, which is a view setting rather than a stage parameter. Standard is the stages' own defaults. Changing any of those parameters by hand shows Custom. [Biome shape smoothing](#biomeMap.smoothing) is on this page but not in the preset.

**What reruns.** Coastline, Relief, Rivers and Biome map are ends of the pipeline: changing their settings redraws them and nothing else. Region borders are different, because the **Land mask** and **Biomes** stages read the region polygons; see [Border points](#regions.borderPoints).

**Close up.** These shapes are what the map shows at the stored scale. Zoomed in past the point where a grid cell spans about eight screen pixels, the coast and region borders are drawn tile by tile from the close-zoom detail model instead, which adds detail the grid does not hold.

**Shortcuts.** Generalisation here is one distance per layer.

- There is no selection by importance. An island or lake whose outline collapses to fewer than three points under the tolerance disappears; nothing else decides which small features stay.
- Each layer is simplified on its own, with no knowledge of the others, so at high settings the coast, the relief bands, the biome shapes and the rivers can drift apart by up to their tolerances.
- Tolerances are fixed in grid cells, not in screen pixels: the stored shapes do not get simpler as you zoom out.
- Nothing is displaced or exaggerated for legibility, as a cartographer would widen a narrow strait or nudge a road off a river.

## Parameters

### coastline.simplify

How far the coast may move to drop a vertex, in grid cells. At 0 every crossing marching squares finds is kept, which is the most faithful and the heaviest outline. Low values remove points that add nothing; higher values give a lighter, more angular coast, and very high ones lose small islands and lakes whose outlines collapse. The water is simplified with the same tolerance. How much there is to simplify depends on [Coast roughness](#landMask.coastRoughness), and what a cell measures depends on [Grid resolution](#height.resolution).

### relief.simplify

How far the outline of each relief band may move to drop a vertex, in grid cells. 0 keeps every crossing. The bands are drawn stacked, the ground above each height covering the one below, so simplifying them shifts where one tint gives way to the next; it does not touch the elevation itself or the hill shading, which stays raster. Rugged terrain has the longest outlines, and so the most to lose.

### rivers.simplify

How far a river may stray from its smoothed line to drop a vertex, in grid cells. It is applied last, after the [smoothing passes](#rivers.smoothing) and the [meanders](#rivers.meander), and it decides much of their weight: smoothing a cell path leaves long runs of nearly collinear points that simplification removes. Higher values give lighter, more angular rivers, and a tolerance as large as the meanders' swing starts to iron them out. Rivers drawn along a valley of the relief skeleton use their own, finer tolerance and ignore this one.

### biomeMap.simplify

How far a biome outline may move to drop a vertex, in grid cells. 0 keeps every crossing. The outlines are traced from smoothed scores, so they are already rounded, and simplification mostly removes points along gentle curves; at high values the curves turn into polygons. It acts after [Biome shape smoothing](#biomeMap.smoothing), which decides how much detail there is to keep.

### rivers.smoothing

How many rounds of Chaikin corner cutting each river gets. Before the first, the river's staircase of cell-to-cell steps is straightened to within half a cell, so only its real turns remain; each pass then cuts every corner at a quarter and three quarters of each segment, doubling the vertices. At 0 rivers are drawn as straight segments with sharp turns; one or two passes round them; more make broad, flowing curves. Confluences are moved onto the smoothed line, so tributaries still meet their river exactly. Meanders are added after smoothing, so the passes do not flatten them. [River simplification](#rivers.simplify) then removes the points the passes added along straight stretches.

### biomeMap.smoothing

How far biome outlines are rounded, in grid cells: the width of the blur that turns each biome into a score before its outline is traced. At 0 there is no blur and the outlines follow the cells, with corners cut at forty-five degrees. Higher values give rounder, simpler shapes, and patches smaller than about three times this disappear from the map, though not from the biome field, so the place details still report them. It is not part of the Detail preset. With [Biome borders](#biomes.shapes) following regions, the patches are whole regions and lose little to it.

### regions.borderPoints

Roughly how many points are drawn along each curved region border; a few more are added when [Border noise](#regions.borderNoise) is on, so the wiggle has points to show in. More points give smoother borders and heavier geometry. It only matters when [Border curvature](#regions.curvature) or border noise is above zero, and very short borders stay straight whatever it is. Unlike the other parameters here it changes the regions themselves: the land mask and the biomes are rasterised from the region polygons, so changing it reruns nearly the whole pipeline and can move a few cells from one region to its neighbour.
