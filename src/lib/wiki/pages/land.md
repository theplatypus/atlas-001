# Land & sea

## In the real world

About 29 % of Earth's surface is dry land and the rest is ocean ([Earth](https://en.wikipedia.org/wiki/Earth)). Where the line falls is not an accident of sea level. The crust comes in two kinds: thick, light [continental crust](https://en.wikipedia.org/wiki/Continental_crust), and thin, dense oceanic crust. Both float on the mantle like blocks of wood of different thickness on water, a balance called [isostasy](https://en.wikipedia.org/wiki/Isostasy), so the continents stand high and the ocean floors lie kilometres lower. Plot how much of the planet lies at each height and you get two peaks, one for the continents and one for the ocean floors, rather than a single bell ([Hypsometry](https://en.wikipedia.org/wiki/Hypsometry)).

Sea level only decides the details: how much of each continent's low margin is flooded. Those flooded margins are the [continental shelves](https://en.wikipedia.org/wiki/Continental_shelf), shallow ledges that end at a remarkably even depth of about 140 m before the slope drops to the deep ocean. During the [Last Glacial Maximum](https://en.wikipedia.org/wiki/Last_Glacial_Maximum), 21,000 years ago, so much water was locked in ice sheets that the sea stood about 125 m lower, and most shelves were dry land. Britain was joined to the continent across [Doggerland](https://en.wikipedia.org/wiki/Doggerland), which the rising sea drowned between 10,000 and 7,000 years ago. Tasmania was joined to Australia until [Bass Strait](https://en.wikipedia.org/wiki/Bass_Strait) flooded about 8,000 years ago. Islands like these, pieces of a continent standing on its shelf, are **continental islands**, as opposed to oceanic islands that were never part of a continent ([Island](https://en.wikipedia.org/wiki/Island)).

Coastlines are rough at every scale. Lewis Fry Richardson noticed that Spain and Portugal reported different lengths for their shared border, because a ruler with a shorter step follows more of its wiggles. Benoît Mandelbrot took this up in a famous 1967 paper ([How Long Is the Coast of Britain?](https://en.wikipedia.org/wiki/How_Long_Is_the_Coast_of_Britain%3F_Statistical_Self-Similarity_and_Fractional_Dimension)): a coast has no definite length, only a **fractal dimension** that says how quickly its measured length grows as the ruler shrinks ([Coastline paradox](https://en.wikipedia.org/wiki/Coastline_paradox)). A coastline seen from space and a stretch of it seen from a cliff look alike: bays within bays, capes on capes.

That self-similarity is why terrain generators build land from fractal noise. [Fractional Brownian motion](https://en.wikipedia.org/wiki/Fractional_Brownian_motion), in practice usually layers of [Perlin noise](https://en.wikipedia.org/wiki/Perlin_noise) or one of its descendants, adds the same pattern at smaller and smaller sizes. Each layer, or **octave**, is finer than the one before by a factor called the **lacunarity**, and weaker by a factor called the **persistence**. Cut such a field at a fixed value and the outline has continents, peninsulas and islands down to the smallest octave ([Fractal landscape](https://en.wikipedia.org/wiki/Fractal_landscape)).

Map generators also borrow a tool from geometry to divide the world into regions. Scatter points over a plane and give each one the ground closer to it than to any other point: the result is a [Voronoi diagram](https://en.wikipedia.org/wiki/Voronoi_diagram), a mosaic of convex cells. Random points give cells of very uneven size. [Lloyd's algorithm](https://en.wikipedia.org/wiki/Lloyd%27s_algorithm) evens them out by moving each point to the centre of its cell and rebuilding the diagram, again and again.

### Further reading

- [Making maps with noise functions](https://www.redblobgames.com/maps/terrain-from-noise/), Red Blob Games: octaves, persistence and how noise becomes land.
- [Polygonal map generation for games](https://simblob.blogspot.com/2010/09/polygon-map-generation-part-1.html), Amit Patel: Voronoi regions, Lloyd relaxation and land chosen region by region, as this generator does.
- [Supercontinent cycle](https://en.wikipedia.org/wiki/Supercontinent_cycle), how continents gather and break apart over hundreds of millions of years.

## How the generator does it

Three stages decide where the land is: **Control points**, **Voronoi regions** and **Land mask**. The **Elevation** stage then builds the terrain around the land they plan.

**Regions.**

1. **Control points** scatters points over the world with a [Poisson-disc sampler](https://en.wikipedia.org/wiki/Supersampling#Poisson_disk), in the fast form given by Robert Bridson in 2007. From a first random point it grows outwards, trying places between one and two spacings from a point already there and keeping those with no other point closer than the spacing, until nothing more fits. It fills the world at a spacing that takes a few percent more points than asked for, then drops the surplus at random. On a planet, distances are measured along the sphere, so points spread evenly over the ground instead of crowding the poles.
2. **Voronoi regions** gives each point its Voronoi cell. On a planet the diagram is built on the sphere itself: each border is equally far, along the ground, from the points on either side, across the 180° line and over the poles too. On a bounded world it is built in a Mercator projection, which stretches latitude exactly as much as longitude at every point, so cells keep their shape on the ground even at high latitudes, then mapped back. Lloyd relaxation can even out the cells first.
3. Each shared border is bowed into a gentle curve and given an irregular wiggle, computed from the border alone so the two regions either side agree exactly. Neighbouring regions are joined in a graph that later stages use: [plates](#topic:plates) are grown from regions, for one.

**Land.**

1. A continent field is drawn from fractal noise, less a bias that sinks the edges of a bounded world (on a planet, spread evenly).
2. Each region is land or sea, by whether the field at its point stands above the sea share. With closed edges, every region touching the frame is sea.
3. The decision is painted onto the elevation grid. Each cell reads its region from a short, noisy distance away, which bends the borders into headlands and inlets, and the result is blurred so the coast rounds the corners.
4. That is blended with the noise itself, by the region influence, and small capes and bays a few cells across are added. Where the sum is positive is land. The sum is kept as well, so the **Coastline** stage can place the shore between cells rather than on their edges.
5. Some ends of landmasses are cut off by a strait as continental islands, before the blur, so their shores are shaped like any other.

![A line of continent noise cut by the sea-share threshold: region sites above it are land, those below are sea](img/sea-share.svg "The sea share is a threshold on the noise, tested at each region's point.")

**After the mask.** The **Elevation** stage keeps every cell of the mask above the sea and may raise more ground out of it: volcanic and coastal islands, described under [Volcanoes & islands](#topic:volcanoes). From then on, every stage takes land to be simply ground above 0 m. The mask itself, and which regions count as land, are left as this stage made them.

**Shortcuts.**

- There is no crust. Land and sea are a threshold on noise, not thick and thin crust floating on the mantle. The [Plates & mountains](#topic:plates) stages then treat land regions as continental and sea regions as oceanic, so on this planet the coastline comes first and the tectonics follow it, the reverse of Earth.
- Sea level is fixed. There are no ice ages to expose the shelves or drown them again; the shelf is a slope of set width in [Terrain texture](#topic:terrain).
- The coast is rough at a few chosen sizes: the bending of region borders, the capes and bays of a few cells, and the noise blended in. Waves, rivers, glaciers and drowned valleys do not shape it.
- Continental islands are cut where a landmass has a narrow neck, by a rule about its shape, not where a rising sea would flood a low land bridge.
- On a bounded world, the spacing of the control points is measured in degrees on the map, not on the ground, so regions far from the equator are narrower than they look.

## Parameters

### landMask.seaLevel

The threshold the continent noise must exceed for a region to be land. It is not a height: sea level in metres is always 0, and this only decides how much of the world is sea. Each region's point is tested against it, so raising it turns the regions on the lowest ground to sea first, shrinking continents and splitting them along their low necks; lowering it joins them up. The noise clusters around its middle value, so small changes near the middle move a lot of coast. On a bounded world it works together with the [Continent bias](#landMask.continentBias), which lowers the noise towards the edges.

### landMask.regionInfluence

How far the coast follows the region borders rather than the noise alone. At 1 the regions shape the land: each is wholly land or sea, so fewer [control points](#controlPoints.count) make chunkier continents, and dragging one point moves the coast with it. At 0 the coast is drawn wherever the continent noise crosses the [Sea share](#landMask.seaLevel), roughened only by the small capes of [Coast roughness](#landMask.coastRoughness), and the regions shape none of it. In between, the two are blended. [Continental islands](#landMask.continentalIslands) need the regions, so there are none at 0.

### landMask.coastRoughness

How far the coast departs from the outline of the regions. It does two things. It bends the region borders into headlands and inlets, in bends about the size of a region that can reach a good part of the way across one, and it adds small capes and bays a few cells of the grid across. At 0 the coast follows the borders exactly, rounded only by a little smoothing. Since the small capes are measured in cells, they become finer as the [Grid resolution](#height.resolution) rises. The bent borders are kept, and the plates stage reads the same ones, so a mountain belt along a coast follows the coast's bends.

### controlPoints.count

How many control points seed the regions, and so how many regions there are. Few points make large regions and chunky continents with smooth outlines; many make small regions and land that can follow the noise into fine peninsulas and islands. The size of a region is the generator's yardstick in many places: a hotspot volcano's cone and swell, the width of old [sutures](#intraplate.sutureWidth) and the size of [continental islands](#landMask.continentalIslands), which are one to three regions, all scale with it. The world gets exactly this many, unless the [Min spacing](#controlPoints.minSpacing) is too large to fit them.

### landMask.closedEdges

Makes every region that touches the frame of a bounded world sea, so each continent ends on a coast of its own instead of being cut off by the edge of the map. Because land is still decided region by region, a continent that would have run off the map stops one region short of it, on a coast bent and roughened like any other. A headland or an island can still reach the edge from the next region in; [Keep land off edges](#height.islandsOffEdges) stops them short of it too. Off, land and islands can run straight into the frame. It has no effect on a planet that wraps all the way round, which has no edge.

### height.islandsOffEdges

Keeps the edge of a bounded world from cutting headlands and islands. [Closed edges](#landMask.closedEdges) makes the regions on the frame sea, but [Coast roughness](#landMask.coastRoughness) can bend a neighbouring region's coast right across them, and [volcanic](#height.hotspotIslands) and [coastal](#height.coastalIslands) islands rise from the sea floor wherever they stand. With this on, land sinks towards the edge within about half a region of it: a headland stops short, and an island is smaller, with a round shore of its own, or stays under the sea. Land farther in is unchanged. It only acts with [Closed edges](#landMask.closedEdges) on, leaves a region made land by hand as it is, and has no effect on a planet, which has no edge. At a [Region influence](#landMask.regionInfluence) of 0 the coast is the noise's alone and only islands are kept off. A world saved before this switch existed opens with it off, so its coasts and islands stay as they were; turn it on to clear its edges.

### landMask.continentBias

Lowers the continent noise towards the edges of a bounded world, so land gathers in the middle. The lowering is nothing near the centre, grows towards the edges and is strongest in the corners. At 0 land is as likely at the edge as anywhere; at high values the world becomes one central continent ringed by ocean. On a planet there is no edge to push land away from, so about a third of the bias is applied evenly everywhere instead, which works like a higher [Sea share](#landMask.seaLevel). It matters less with [Closed edges](#landMask.closedEdges) on, which already makes the frame sea.

### landMask.noiseScale

The size of the continent noise's largest features, in world units (degrees). Larger values give bigger continents and wider oceans; smaller values break the land into many smaller masses. With a high [Region influence](#landMask.regionInfluence) the noise is only read at each region's point, so features much smaller than a region tend only to make neighbouring regions flip between land and sea at random, scattering small islands.

### landMask.octaves

How many layers of ever finer detail the continent noise has. One octave gives smooth blobs; more add peninsulas, bays and islands at smaller and smaller sizes. Layers finer than about two cells of the grid cannot be drawn and are dropped, and the stage notes how many it used. Each layer's size and weight come from [Lacunarity](#landMask.lacunarity) and [Persistence](#landMask.persistence).

### landMask.persistence

How much each finer layer of continent noise counts against the one before. Low values let the largest layer dominate, for compact continents with smooth coasts; high values give the fine layers nearly equal weight, for ragged, broken land with many islands. It only matters with more than one [octave](#landMask.octaves).

### landMask.lacunarity

How much finer each layer of continent noise is than the one before: at 2 each layer's features are half the size of the last. Higher values jump quickly to small detail, leaving a gap between the large shapes and the fine ones; lower values fill in the sizes between. Higher values also reach the grid's finest size in fewer layers, so fewer of the [octaves](#landMask.octaves) are used.

### controlPoints.minSpacing

The closest two control points may lie, in world units. At 0 the stage works the spacing out from the world's area and the [point count](#controlPoints.count), so that the points just fill the world. With the Poisson-disc [sampler](#controlPoints.sampler) this is a floor: a value below that spacing changes nothing, since the points are already further apart. A larger one leaves no room for all of them, and the world has fewer regions than asked, as many as fit. With dart throwing, any value replaces the worked-out spacing, and a small one lets points fall close together.

### controlPoints.margin

A strip along the edge of a bounded world, in world units, where no control point is placed. Regions still reach the edge, but their points lie inside, so the cells along the frame stretch further from their points. A planet has no edge, and points go right up to its poles, so the margin only counts where the [Latitude limit](#controlPoints.latitudeLimit) stops short of them.

### controlPoints.attemptsPerPoint

How hard the stage looks for room for each point. The Poisson-disc [sampler](#controlPoints.sampler) tries this many places around a point before deciding that nothing more fits there. Around 30 finds nearly all the room there is; more pack the points slightly closer to evenly, for a little more time. With only a few, it gives up while there is still room, and has to start again at a smaller spacing until it has the count, so the points come out less even. Dart throwing tries this many random positions for each point and leaves the point out if all of them are too close to another.

### controlPoints.sampler

How the control points are scattered. **Poisson disc** grows the points outwards from the first until the world is full, so they are evenly spread, with no large gap and no two too close, and there are as many as asked for. **Dart throwing** drops points at random and keeps those far enough from the others. It is slower, leaves more uneven gaps, and on a planet comes out about an eighth short of the count. It is kept for worlds saved before the Poisson-disc sampler, which open with it so that their regions stay where they are when they regenerate, and edits to them still apply. Switching such a world to Poisson disc moves every control point, and with them the continents.

### controlPoints.latitudeLimit

How far from the equator a planet's control points are placed, in degrees of latitude. At 90 they are spread over the whole sphere, poles included. Below it, no point lies nearer a pole than the limit, less the [border margin](#controlPoints.margin), so the regions nearest the poles grow large to cover them. The hotspots the generator places keep to the same limit; those you add by hand can go anywhere. A planet saved when maps stopped at 85° opens with 85, which leaves its control points where they were. Bounded worlds ignore it.

### regions.relaxation

How many passes of Lloyd relaxation even out the regions. Each pass moves every region's point to the centre of its cell and rebuilds the diagram. At 0 the cells keep the irregular sizes of random points; a few passes make them nearly uniform, close to a honeycomb, and the coasts drawn from them more regular. The moved points are what the land and later stages use; the control points themselves stay where they were placed.

### regions.clipMargin

Room left around the world, in world units, when the region cells are cut out of the Voronoi diagram. At 0 the cells fill the world; above it, a strip along the frame belongs to no region. There the noise alone decides between land and sea, or it is sea when [Closed edges](#landMask.closedEdges) is on, and no hotspot is placed in it. On a planet there is no frame, and what is left out is a cap of this many degrees round each pole.

### regions.curvature

How far region borders bow away from the straight edges of the Voronoi diagram. At 0 the cells are straight-sided polygons, and coasts and borders drawn from them read as a mesh laid over the world. Higher values bend each border into a curve, never so far that it crosses another or turns a cell inside out. It shapes everything drawn along region borders, the coast included when the [Region influence](#landMask.regionInfluence) is high.

### regions.borderNoise

A small, irregular wiggle laid along each region border, so regions, and maps that follow them, look less drawn with a ruler. It fades out where borders meet and stays within the same room as the curve, so a wiggling border cannot cross another either. At 0 borders are smooth curves. It works on top of [Border curvature](#regions.curvature), and how finely it shows depends on [Border points](#regions.borderPoints).

### regions.borderPoints

Roughly how many points are drawn along each curved region border; a few more are added when [Border noise](#regions.borderNoise) is on, so the wiggle has points to show in. More points give smoother borders and heavier geometry. It only matters when [Border curvature](#regions.curvature) or border noise is above zero, and very short borders stay straight whatever it is. The [Detail setting](#topic:drawing) sets it too, but it is more than drawing: the land mask and the biomes are rasterised from the region polygons, so changing it reruns nearly the whole pipeline and can move a few cells from one region to its neighbour.
