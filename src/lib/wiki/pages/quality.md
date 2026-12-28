# Quality

## In the real world

Maps of the real terrain are grids too. A [digital elevation model](https://en.wikipedia.org/wiki/Digital_elevation_model) stores the height of the ground at regularly spaced points, and its **resolution** is the spacing between them. Everything about it follows from that one number.

- [GTOPO30](https://en.wikipedia.org/wiki/GTOPO30), a global model developed by the US Geological Survey, has a spacing of 30 arc-seconds, about 1 km.
- The [Shuttle Radar Topography Mission](https://en.wikipedia.org/wiki/Shuttle_Radar_Topography_Mission) mapped the land between 56°S and 60°N from the Space Shuttle Endeavour on an 11-day flight in February 2000. Its data was first released at 3 arc-seconds, about 90 m, and later at 1 arc-second, about 30 m, for the whole world.
- The [Copernicus DEM](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) offers the globe at 30 m and 90 m, and Europe at 10 m.
- The [GEBCO](https://www.gebco.net/data-products/gridded-bathymetry-data) grid, which covers the ocean floor as well as the land, is laid out every 15 arc-seconds, about 460 m at the equator.

Finer is not free. Halving the spacing quadruples the number of points: a 1 arc-second model holds nine times as much as a 3 arc-second one of the same area, and every calculation over it, from slopes to drainage, grows at least in proportion. So each user picks the coarsest grid that still shows what they need. A flood model wants metres; a global climate model makes do with tens of kilometres or more.

What a grid cannot show, it does not merely lose. The [Nyquist–Shannon sampling theorem](https://en.wikipedia.org/wiki/Nyquist%E2%80%93Shannon_sampling_theorem) says a signal can only be captured if it is sampled at more than twice its highest frequency: on a map, a feature needs to be at least two cells across to appear. Anything finer either averages away, so peaks come out lower and slopes gentler than they are, or turns into false patterns, [aliasing](https://en.wikipedia.org/wiki/Aliasing). The coast, the rivers and the valleys drawn from a coarse grid are the generalised versions of the real ones (see [Map drawing](#topic:drawing)).

### Further reading

- [SRTM 1 Arc-Second Global](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-digital-elevation-shuttle-radar-topography-mission-srtm-1), USGS: the 30 m model and how to get it.
- [GEBCO gridded bathymetry](https://www.gebco.net/data-products/gridded-bathymetry-data), the global grid of the sea floor.
- [Spatial resolution](https://en.wikipedia.org/wiki/Spatial_resolution), the general idea across imaging and mapping.

## How the generator does it

Two settings decide how much detail the generator computes, and so how long it takes.

**The grid.** Nearly everything is computed on one grid of cells: the **Land mask**, the **Elevation**, **Flow routing**, **Climate**, **Lakes & discharge**, **Rivers** and **Biomes** all work on it. Its size is the [Grid resolution](#height.resolution): the number of cells along the longer side of the world, the other side following the world's proportions so cells come out about square in degrees. A planet has no such sides. Its cells lie on a cube blown up to a sphere, six square faces whose edges are each a quarter of the resolution, so four faces in a row go once round the equator. Cells are then nearly the same size everywhere, the poles included. The **Land mask** runs before the **Elevation** but reads the resolution from it, so changing it regenerates almost the whole world.

A new world sets the resolution from its size, so that cells are always about 0.23° across, some 26 km north to south: 256 cells for a region, 512 for a continent, 1,536 for a planet, which is also the most a new world is given. The cost of most stages grows with the number of cells, and that grows with the square of the resolution: doubling it means four times the cells.

The grid also limits the noise. Each octave of the terrain and continent noise is smaller than the one before by the lacunarity, and once an octave's features would be smaller than two cells the grid cannot sample them. The stages drop those octaves, which makes the result cleaner and the work smaller, so beyond a point [Terrain noise octaves](#height.octaves) and [Continent noise octaves](#landMask.octaves) do nothing at a low resolution.

**The relief skeleton.** Mountains are built differently. The **Relief skeleton** stage works out ridges and a tree of valleys on scattered points rather than on the grid, and only over mountainous ground: where mountain building could raise the land by more than 400 m, plus a margin and a ring of outlets around it. The points are densest where the mountains could rise highest and thin out towards the edge, their spacing doubling up to four times. Their finest spacing is the smallest step on a fixed ladder, each step about 1.4 times the last and never finer than 4.5 km, at which the expected number of points fits the [Point budget](#skeleton.pointBudget). The **Elevation** stage then raises the mountains along the skeleton. At most 60,000 valley and ridge anchors are stored, so a saved world stays a manageable size.

**Close up.** Zoomed in past the grid, the map adds detail that is computed from the stored world, the position and the zoom, never stored: finer coasts, terrain and region borders. The grid decides what is stored and what every later stage works with; close-zoom detail only decorates it.

**Shortcuts.**

- One resolution serves every field. The climate and the biomes do not need cells as fine as the terrain does, but they get the same grid.
- Cells are not quite equal. On a planet the largest, in the middle of a face, covers 1.4 times the ground of the smallest, at a corner. On a region or a continent cells are equal in degrees, so they narrow away from the equator: at 60° a cell is half as wide on the ground. Stages that measure distance correct for both, but the detail per kilometre is not even.
- A world generated at another resolution is not the same world with more detail. The large shapes mostly come from the same noise, but coasts, rivers and valleys are worked out again on the new grid and differ in their details.

## Parameters

### height.resolution

The number of cells along the longer side of the world, for the land mask and the elevation alike; the other side follows the world's proportions. On a planet it is the number of cells once round the equator. Higher values give finer coasts and terrain and more precise river courses, at a cost that grows with the square of the value, in time, in memory and in the size of a saved world. A new world picks it from its size so cells are about the same across region, continent and planet. Several settings are measured in cells and scale with it, among them the simplifications on [Map drawing](#topic:drawing), [Biome shape smoothing](#biomeMap.smoothing) and [Meander](#rivers.meander); others are deliberately independent of it, such as [Min catchment](#rivers.minCatchment) and [Strait width](#landMask.straitWidth).

### skeleton.pointBudget

The most points the relief skeleton is worked out on. More points give finer valleys and ridges on large worlds and take longer. The spacing between points never goes below 4.5 km, so a small world may already be at its finest well within the budget, and raising it further changes nothing. Spacings also come in steps, so a small change to the budget often leaves the skeleton exactly as it was. It only concerns mountainous ground, and it interacts with [Grid resolution](#height.resolution), since the skeleton's coarsest points are about two grid cells apart at the edge of the mountains. Changing it regenerates the skeleton and everything built on it, from the elevation onward.
