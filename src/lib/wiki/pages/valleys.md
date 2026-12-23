# Valleys & erosion

## In the real world

A mountain range is what is left when two things compete: tectonic uplift raising the rock, and erosion wearing it down. Running water does most of the wearing. A river cuts into its bed faster where it carries more water and where it runs steeper, and geomorphologists sum this up in the [stream power law](https://en.wikipedia.org/wiki/Stream_power_law), E = K·A^m·S^n: the erosion rate grows as a power of the area drained upstream, A, and of the channel slope, S. Rivers that seem to be in balance with uplift give a ratio m/n of about one half. Where uplift and incision balance, the range stops growing taller and its shape stays steady while the rock moves through it.

The water does not cut at random. Each valley drains a catchment bounded by a [drainage divide](https://en.wikipedia.org/wiki/Drainage_divide), the crest from which water runs one way or the other, and the valleys join into trees. Those trees have regular proportions, the same on every continent:

- the longest stream in a basin grows with the basin's area to a power slightly under 0.6, which is [Hack's law](https://en.wikipedia.org/wiki/Hack%27s_law): basins get relatively longer and narrower as they grow;
- streams can be ranked by the [Horton–Strahler order](https://en.wikipedia.org/wiki/Strahler_number): two first-order streams meet to make a second-order one, two of those a third-order one, and so on. Each order has fewer streams than the one below it, by a bifurcation ratio of between 3 and 5 in most British rivers;
- in folded mountains the rock's grain steers the water: long valleys follow the soft bands along the range, and short tributaries come down the hard ridges at right angles to them. This is the [trellis pattern](https://en.wikipedia.org/wiki/Drainage_system_%28geomorphology%29) of the Appalachians, as opposed to the branching, dendritic pattern of uniform rock.

A river cuts a [V-shaped valley](https://en.wikipedia.org/wiki/V-shaped_valley): it saws down at the bottom, and the slopes on either side fail and slide in until they reach the steepest angle they can hold. Ice works differently. Above the [snow line](https://en.wikipedia.org/wiki/Snow_line), more snow falls each year than melts, and it compacts into glaciers that flow downhill until they reach ground warm enough to melt them; the gain above and loss below is the glacier's [mass balance](https://en.wikipedia.org/wiki/Glacier_mass_balance). A glacier fills its whole valley and scours the walls as well as the floor, leaving a [U-shaped valley](https://en.wikipedia.org/wiki/U-shaped_valley) or trough: a broad, flat floor between steep, straight sides. Ice is not bound to flow downhill along its bed as water is, so it can dig hollows hundreds of metres deeper than the valley below them. This [overdeepening](https://en.wikipedia.org/wiki/Overdeepening) leaves basins that fill with lakes once the ice is gone, and, where the trough reaches the sea, a [fjord](https://en.wikipedia.org/wiki/Fjord).

The rock worn away does not vanish. Rivers carry it off as gravel, sand and mud, and drop it wherever they slow down. Where a steep valley opens onto a plain, the river spreads its load into an [alluvial fan](https://en.wikipedia.org/wiki/Alluvial_fan). In a [closed basin](https://en.wikipedia.org/wiki/Endorheic_basin) everything stays, and the floor becomes flat. What reaches a shallow sea piles up into a [delta](https://en.wikipedia.org/wiki/River_delta), new land that the river crosses in several branches.

A basin that fills with water spills over the lowest point of its rim, and the outflow cuts that notch down, draining the lake partly or wholly. The cut can be sudden: about 17,000 years ago Lake Bonneville, a far larger lake in the basin of today's Great Salt Lake, breached the natural dam at Red Rock Pass and sent a flood down the Snake River ([Bonneville flood](https://en.wikipedia.org/wiki/Bonneville_flood)).

Working out where water goes on a map is a problem of its own. On a gridded elevation model, the classic answer is to send each cell's water to the steepest of its eight neighbours, the D8 method of [O'Callaghan and Mark (1984)](https://doi.org/10.1016/S0734-189X%2884%2980011-0). Hollows with no way out stop that water, so they are first filled up to the level at which they would spill. [Priority-flood](https://doi.org/10.1016/j.cageo.2013.04.024) (Barnes, Lehman and Mulla, 2014) does this in one sweep, flooding inward from the outlets lowest first, and can leave a tiny slope across each filled hollow so the water still knows which way to go.

### Further reading

- [Braun and Willett (2013)](https://doi.org/10.1016/j.geomorph.2012.10.008), the fast implicit solution of the stream power law that the relief skeleton uses.
- [Fluvial processes](https://en.wikipedia.org/wiki/Fluvial_processes), how rivers erode, carry and deposit sediment.
- [Cirque](https://en.wikipedia.org/wiki/Cirque), the bowl a glacier carves at a valley's head, and [Tarn](https://en.wikipedia.org/wiki/Tarn_%28lake%29), the lake that fills it.

## How the generator does it

Valleys come from four stages. The **Relief skeleton** decides where the valleys and ridges of the mountains run and how deep they are cut. **Elevation** turns that skeleton into ground. **Flow routing** then decides where water goes on the stored grid, and **Lakes & discharge** decides which hollows hold lakes and how far their outflow has cut the rim. The plains have no skeleton: their relief comes from [Terrain texture](#topic:terrain).

**The relief skeleton.**

1. The stage covers the mountainous land: wherever plate uplift, ancient ranges or hotspot volcanoes would raise the ground by more than 400 m, plus a margin. It scatters points over it, closest together in the highest mountains, as many as the [Point budget](#skeleton.pointBudget) allows.
2. It works out a first climate over the mountains as they stand before any valley, with the [climate](#topic:climate)'s own model and settings on a grid of cells about 100 km wide. The climate stage itself can only run once the relief is finished.
3. On those points it runs a landscape-evolution model. Uplift raises each point in proportion to what the mountains would add there, and running water wears it down by the stream power law, with the square root of the water it drains and the slope to the next point downstream. The water is the area drained, counted for more where the first climate's rain runs off most, by [Rain-driven erosion](#skeleton.rainErosion). It takes 24 implicit steps after Braun and Willett, and works out again every four steps where each point drains. [Strike alignment](#skeleton.strikeAlignment) makes it easier for big rivers to erode along a range than across it.
4. The model gives the arrangement of valleys and ridges, not their depth in metres. Each valley bed is then cut down by a share of the mountains' height above the uplands they stand on, set by [Erosion](#skeleton.erosion): the full share near a valley's mouth, less towards its head. Beds are then lowered where needed so that none rises downstream.
5. Ice carves the valleys whose ground stands near or above the snowline: the height where the first climate's snowfall and melt balance, a year's snow being the rain of its freezing months and each warm day melting 6 mm of ice for every degree above freezing. With [Snowline](#skeleton.snowline) set to Latitude, it depends on latitude alone instead. Ice gathers above it, flows down the valley tree, and melts below it. Where it ran, the bed is lowered by the square root of the ice passing, never below 200 m and never more than 500 m below the bed downstream. Where a glacier ends, the bed is left where it was, so a basin can open behind it. How much ice ran is stored on each valley, to give it a trough's shape.
6. The valleys draining more than a small area are stored as trees of anchors, and ridges are traced along the divides between their catchments, at most 60,000 anchors in all.

The skeleton is checked against real ranges on fixed calibration worlds: valley length follows Hack's law with an exponent between 0.5 and 0.62, each Strahler order has three to five times fewer valleys than the one below, and valleys leave a straight range at the regular spacing Hovius (1996) found for linear mountain belts.

**Elevation.** Inside the mountains, elevation is a function of the skeleton. Each valley and ridge is a smooth curve through its anchors, bent between them by [Variation](#skeleton.variation). The high ground rises to the ridge crests, and every valley lowers it to its bed, with a floor that widens with the area drained, two walls shaped independently with spurs and gullies, and a shallow channel wandering across the floor. Where ice ran, the floor is wider and the walls rise later and steeper, into a U. At the edge of the mountains this blends into the plains' terrain. At close zoom, a further nine passes of stream-power erosion wear the mountains down to finer gullies, and any slope left steeper than 45° fails.

**Sediment.** The rock cut from the mountains is then sent down the valleys, as [Deposition](#height.deposition) sets.

1. Each cell of the mountains gives a share of the rock its valleys lost. It travels down the same drainage as the rivers.
2. A river can carry more where it holds more water and runs steeper. Where the slope eases it can no longer carry its load and drops part of it, raising the ground: at the foot of the mountains this builds fans. Between valley walls a river carries far more than on open ground, so the valleys stay carved.
3. A closed hollow keeps everything that reaches it, up to the level where it would spill. Most get too little to fill.
4. What reaches the sea builds a lobe of new land, up to 3 m high and six cells out from the coast, unless the water is deeper than 120 m. The rest is lost to the deep sea. A lobe never closes the channel around an island.

**Flow routing.**

1. The skeleton's valleys are burned into a copy of the elevation: every grid cell a valley crosses is lowered to that valley's bed, so water can follow valleys narrower than a cell.
2. Hollows are filled by priority-flood, leaving the slope set by [Fill epsilon](#flow.fillEpsilon). The sea, and optionally the edge of the world ([Drain at world edge](#flow.drainAtBorder)), are the outlets.
3. Each land cell sends its water to its steepest lower neighbour, each slope jittered first by [Wander](#flow.wander). Where a skeleton valley leads on to a cell further down the drainage, the water goes that way instead.
4. Upstream cell counts are added up downstream, the flow accumulation that [Rivers & lakes](#topic:rivers) start from.
5. On open ground where less than the [Channel area](#flow.channelArea) has gathered, water spreads over every lower neighbour rather than the steepest one: widely on gentle slopes, and almost all to the steepest neighbour above 10 m per km ([Diffuse flow](#flow.diffuseFlow)). Filled hollows, the skeleton's valleys and channels always send their water one way.

**Lakes & discharge** then puts a lake in each filled hollow that holds water, as its topic page explains. A lake that overflows has its rim cut by [Sill erosion](#water.sillErosion), and sits below the cut.

**Shortcuts.** This is not a simulation of erosion through time.

- On the stored grid, only the mountains have carved valleys. Plains rivers run over the terrain's own relief, and their valleys appear only at close zoom, cut along the drawn rivers.
- The landscape model is run only to find where valleys go. Their depths come from a formula that scales the mountains' height, so that the highest peaks keep their set elevation.
- Sediment is laid down in one go, on the finished mountains, rather than as they wear down. Only about a twentieth of the rock cut away is kept, since most of it would long since have reached the deep sea, and rivers never cut into it again on the stored grid.
- All rock is equally hard, apart from the grain along a range that strike alignment stands for.
- Ice only follows valleys, so lowlands never hold ice sheets, and it comes from today's climate rather than a past ice age. The climate that shapes the mountains is not worked out again once their valleys are cut.
- Ice never cuts below 200 m, so troughs never drown into fjords. Fjord coasts come from [Coast roughness](#landMask.coastRoughness) instead.
- Once water has gathered into a channel, it runs to exactly one neighbour. A lake's rim is cut once, by a formula, rather than worn down over time.

## Parameters

### skeleton.erosion

How deeply running water cuts the valleys below the crests. At 1, the bed of a trunk valley near its mouth is cut about two thirds of the way down from the mountains' surface to the uplands they stand on, and valley heads less. Each further unit cuts two thirds of what is left: about 89 % at 2 and 96 % at 3, for deep gorges between knife-edge ridges. At 0 no valley is carved and the ranges stand as uplift raised them, as smooth swells. Erosion lowers the valleys rather than the crests, so the highest peaks, set by [Max elevation](#height.maxElevation), change little.

### skeleton.glaciation

How much glaciers carve the valleys that rise near or above the snowline, which [Snowline](#skeleton.snowline) sets from the climate or from latitude alone. Where ice ran, valleys become broad troughs with steep walls, and where a glacier ended its bed is lowered behind a lip, leaving a basin that can hold a lake. Higher values carve deeper, up to 500 m below the bed downstream, though never below 200 m above sea level. Above 1, troughs deepen further but grow no wider. At 0 the valleys stay as the rivers cut them. Mountains that never reach the snowline are left unchanged, so tropical ranges need a high [Max elevation](#height.maxElevation) to hold glaciers. The basins it leaves keep their lakes better with a low [Sill erosion](#water.sillErosion).

### height.deposition

How much of the rock the rivers cut from the mountains is laid down again on the land and along the coast. At 1, about as much settles as on Earth: fans where valleys leave the mountains, flat floors in closed basins, and lobes of new land at the mouths of rivers that carry enough. Higher values bury more. At 0 nothing settles. The **Sediment** and **Delta land** maps show where it went. Whether rivers split into branches on a lobe is set by [Delta catchment](#rivers.deltaCatchment), where 0 builds no delta.

### skeleton.snowline

What decides where ice gathers. With **Climate**, a glacier grows where more snow falls in a year than melts, so a wet range holds more ice than a dry one at the same latitude, and a colder planet has more ice everywhere. With **Latitude**, ice gathers above a snowline that depends on latitude alone, about 600 m at the poles and 5,200 m at the equator, whatever the climate, as in worlds made before this setting existed.

### skeleton.rainErosion

How much the rain counts in how deeply valleys are cut. At 1, a river's power to erode comes from the water that runs off its catchment, so the wet side of a range is cut deeper than the dry side. The rain is that of a first, coarse climate worked out before the valleys are cut. At 0 the power comes from the area drained alone, wet or dry.

### skeleton.strikeAlignment

How strongly a range's direction steers its valleys. Raising it makes erosion easier along the range than across it for big rivers, while small streams still run straight down the flanks, and it ripples the uplift into parallel folds. The result is the trellis pattern of folded mountains: long valleys running along the range, fed by short tributaries at right angles. At 0 the water ignores the range's direction and the valleys branch like a tree. Around 0.2, valleys leave a straight range about half its half-width apart, the spacing found in real linear ranges; from about 0.35 they all drain along it.

### skeleton.variation

How far valleys and ridges bend between their anchors. Each curve still passes exactly through its anchors, and the bends taper to nothing at each one. The same setting also roughens the width of valley floors and walls and the height of the crests along their length. At 0 every valley and ridge is a smooth spline through its anchors, which reads as tidy and artificial; higher values give the irregular, kinked courses of real mountain valleys.

### flow.wander

How freely water picks between nearly equal ways down. Before the steepest neighbour is chosen, each slope is scaled by a fixed random factor, between half and one and a half times at 1, so a slightly gentler way down sometimes wins. Water only ever moves to a lower cell, so it still always drains. At 0 it always takes the steepest, which on an even slope gives rows of parallel streams that never meet; higher values let them wander and run together into branching networks. In the mountains, water follows the skeleton's valleys wherever they lead lower, so wander matters most on plains and hills. The combs it prevents show most with a low [Min catchment](#rivers.minCatchment).

### flow.diffuseFlow

How broadly water spreads over gentle ground before it gathers into a channel. At 1, each cell of open ground sends its water to all its lower neighbours, the steeper ones taking more, so plains drain in broad sheets that gather into rivers. On steep ground nearly all of it takes the steepest way whatever the setting. At 0 each cell drains to a single neighbour everywhere. Valleys of the mountains and hollows never spread their water.

### flow.channelArea

How much land it takes to gather a channel. Water stops spreading once this much land drains through a place, and runs in a single stream from there on. Small values draw channels close to the divides; large ones leave broad sheets on the plains. No river starts on less land than this, even where [Min catchment](#rivers.minCatchment) would allow it. It only matters while [Diffuse flow](#flow.diffuseFlow) is above 0.

### water.sillErosion

How deep the water overflowing a basin has cut through its rim. The cut grows with the square root of the overflow: this many metres for a hundred cells' worth of discharge, so a lake fed by a big river is cut down further. The lake then sits below the cut, and a hollow shallower than the cut drains away and keeps no lake. A closed basin, whose lake evaporates everything that reaches it, is never cut. Lower values keep more and larger lakes; at 0 every overflowing basin fills to its brim. It works with [Glaciation](#skeleton.glaciation), whose deep basins survive large cuts, and with [Climate influence](#water.climateInfluence) and [Channel loss](#water.channelLoss), which decide how much water overflows.

### flow.fillEpsilon

The slope left across each hollow when it is filled, in metres per cell, so that water still drains through it. Filling raises a hollow to the level of its lowest outlet; without a slope, the filled surface would be dead level and water on it could find no lower neighbour to move to. The default is a hundredth of a metre, enough to give a direction without changing the ground. At 0 each step still rises by the smallest amount a height can, so water always drains. Larger values make the filled surface climb noticeably over wide hollows and override real bumps of the ground smaller than the slope. It is a technical setting that rarely needs changing.

### flow.drainAtBorder

Whether water can leave the map at its edge, as well as into the sea. On, the map behaves like a window onto a larger land: rivers can run off the edge, and low ground at the border drains through it. Off, the map is a closed world: every drop must reach the sea or end in a lake, so low ground at the border becomes a basin that may hold one. On a planet the east and west edges wrap round, so only the poles can act as an edge. It concerns flow routing only: the relief skeleton always lets its valleys leave at an edge that does not wrap.
