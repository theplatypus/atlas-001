# Rivers & lakes

## In the real world

A river carries what is left of the rain once the land has taken its share. Of the rain that falls on land, about two thirds is evaporated, transpired by plants or soaked into the soil, and about a third runs off into streams and rivers ([USGS: Surface runoff and the water cycle](https://www.usgs.gov/special-topics/water-science-school/science/surface-runoff-and-water-cycle)); evaporation and transpiration together are [evapotranspiration](https://en.wikipedia.org/wiki/Evapotranspiration). How large that rest is depends mostly on two numbers: the rainfall, and the **potential evaporation**, how much water the warmth and dryness of the air could evaporate if water were always there. In a wet climate the ground can only evaporate so much and nearly all the extra rain runs off; in a dry one the ground could evaporate far more than falls, and almost nothing does. Budyko described this curve, and [Pike (1964)](https://doi.org/10.1016/0022-1694%2864%2990022-8) gave it a simple closed form.

Every point on land belongs to a [drainage basin](https://www.usgs.gov/special-topics/water-science-school/science/watersheds-and-drainage-basins), the area whose water flows past it, and a river's flow, its [discharge](https://en.wikipedia.org/wiki/Discharge_%28hydrology%29), grows downstream as basins join. How closely streams are spaced, the [drainage density](https://en.wikipedia.org/wiki/Drainage_density), depends on climate, on how readily the ground soaks water up, and on relief: wet, impermeable or rugged ground has more streams. Streams are ranked by their [Strahler order](https://en.wikipedia.org/wiki/Strahler_number), from 1 for a headwater with no tributaries to 12 for the Amazon at its mouth.

Rivers do not only gain water. In dry country a [losing stream](https://en.wikipedia.org/wiki/Losing_stream) shrinks downstream as water seeps into the ground below and evaporates from its surface. Many dry up for part of the year: such [intermittent rivers](https://en.wikipedia.org/wiki/Intermittent_river) drain arid and semi-arid regions that cover about a third of Earth's surface. A big river can still cross a desert on water from rainier lands upstream, as the Nile crosses the Sahara, while a smaller one runs out on the way. The Okavango never reaches the sea at all: it spreads into an inland delta in the Kalahari, where nearly all its water evaporates or is transpired ([Okavango Delta](https://en.wikipedia.org/wiki/Okavango_Delta)).

A lake forms where water flows into a hollow faster than it can escape by an outflow, by seepage or by evaporation ([USGS: Lakes and reservoirs](https://www.usgs.gov/special-topics/water-science-school/science/lakes-and-reservoirs)), and what it becomes depends on that balance:

- if more water reaches it than its surface evaporates, it fills to the lowest point of its rim and overflows. Its water keeps moving, and it stays fresh;
- if it evaporates everything that reaches it before it fills, it has no outlet. It is the end of an [endorheic basin](https://en.wikipedia.org/wiki/Endorheic_basin), a closed basin whose lake grows or shrinks until evaporation balances inflow. The salts the rivers bring stay behind as the water evaporates, making a [salt lake](https://en.wikipedia.org/wiki/Salt_lake) such as the Great Salt Lake or the Dead Sea;
- if even less water arrives, the lake dries out for most of the time and leaves a [dry lake bed](https://en.wikipedia.org/wiki/Dry_lake), a playa or salt flat.

Where rivers cross gentle ground they wander. A [meander](https://en.wikipedia.org/wiki/Meander) grows as the current erodes the outer bank of each bend and deposits sediment on the inner one, so the channel migrates back and forth across its floodplain within a belt typically 15 to 18 times its width. A steep mountain stream, cut into rock and pushed straight down by its slope, meanders far less.

Where a river reaches the sea, its current spreads out and slows, and drops the sediment it carries. If the waves and tides cannot carry that sediment away, it builds a [river delta](https://en.wikipedia.org/wiki/River_delta), across which the river splits into several [distributaries](https://en.wikipedia.org/wiki/Distributary). Deltas need large rivers carrying plenty of sediment onto a low coast; the Nile, the Mississippi and the Ganges–Brahmaputra build them, while many other rivers end in an estuary.

### Further reading

- [Drainage basin](https://en.wikipedia.org/wiki/Drainage_basin), how catchments, divides and river networks fit together.
- [USGS: Streamflow and the water cycle](https://www.usgs.gov/special-topics/water-science-school/science/streamflow-and-water-cycle), what makes a river's flow rise and fall.
- [Potential evaporation](https://en.wikipedia.org/wiki/Potential_evaporation), the measure of how much water the air could take up.

## How the generator does it

Rivers and lakes come from four stages. **Flow routing** gives every land cell its way downhill and counts the cells upstream of each, as [Valleys & erosion](#topic:valleys) explains. **Climate** gives each cell its rainfall and temperature. **Lakes & discharge** turns those into water, and **Rivers** draws the network.

**Lakes & discharge.**

1. Each land cell sheds runoff, worked out from its rainfall and its potential evaporation with Pike's form of the Budyko curve. Potential evaporation comes from the [Climate](#topic:climate) stage, month by month or from the mean temperature alone ([Evaporation model](#climate.evaporationModel)).
2. Runoff is counted against a reference of 450 mm a year, about the mean of a generated world's land. Discharge is measured in cells of that reference: a temperate cell sheds about 1, a desert cell next to nothing. With [Climate influence](#water.climateInfluence) below 1, every cell sheds part of the same water whatever its climate.
3. The water is walked down the flow directions, upstream cells first, and spreads where flow routing [spread it](#flow.diffuseFlow). Wherever rain falls short of potential evaporation, a channel loses water to the dry ground: the square root of its discharge falls a little with every cell it crosses, by [Channel loss](#water.channelLoss) times how dry the ground is.
4. Each hollow that flow routing filled can keep a lake. The lake spreads from its lowest cell, always on to the lowest cell beside the water, until its surface evaporates what reaches it; open water evaporates a fifth more than the land's potential evaporation, less the rain falling on it. A lake that fills to its rim overflows as a freshwater lake, and its outflow cuts the rim by [Sill erosion](#water.sillErosion), so the lake settles at the level of the cut. A lake that evaporates everything first is saline, with no outlet, and one too small to cover three cells becomes a salt flat. Every lake is one body of water: where ground above the water parts a hollow's water into pools, each pool of at least three cells is a lake of its own. A hollow shallower than 8 m keeps no lake.
5. In a closed basin, nothing reaches the rim: all of the basin's water ends in its lake.

**Rivers.**

1. A cell carries a river when its discharge reaches [Min catchment](#rivers.minCatchment), it is land outside any lake, and its water has gathered into a channel ([Channel area](#flow.channelArea)). Using discharge rather than bare catchment means a river needs rain to start, and stops where dry ground has taken its water.
2. The cells where the network changes shape become its nodes: sources, confluences, mouths into the sea, a lake or the edge of the world, sinks where a river dries up on land, and delta apexes. The runs between them become reaches, each with its length, drop, discharge and Strahler order. Only an overflowing lake has an outflow river. The network is checked to be a valid tree in which every path ends at a mouth or a sink.
3. A reach that ends at a sink, or with less than 85 % of the most water it carried, is drawn as an intermittent, seasonal stream.
4. A river reaching the sea with at least [Delta catchment](#rivers.deltaCatchment), over ground no higher than 120 m, splits into a delta: its own channel plus one to three side branches fanning out to the sea. A river that has built a lobe of new land ([Deposition](#height.deposition)) splits where the lobe begins, however small it is, as long as its branches find room to reach the shore.
5. River lines are smoothed along whole rivers, through every confluence, so they do not kink where tributaries join. Where a river runs down a valley of the relief skeleton, its line is that valley's channel. Elsewhere it is bent into [meanders](#rivers.meander), and then simplified for storage as [Map drawing](#topic:drawing) sets.

**Shortcuts.** This is a water balance for an average year, not a hydrological model.

- There are no seasons, floods or droughts. "Intermittent" marks a reach that loses water on the way; it is not worked out from monthly flows.
- Groundwater, springs and karst are not modelled. The loss to dry ground stands for seepage and evaporation from the channel together.
- Rivers move no sediment here: it is laid down once, before them, by [Deposition](#height.deposition). Meanders are drawn, not migrated: they never change where water goes, and there are no oxbow lakes or braided channels.
- The branches of a delta are drawn on its land. No wave, tide or current along the shore shapes it.
- Lakes form only in hollows of the terrain. There are no lakes behind landslides, ice or moraines, and a lake does not change the land around it. The lakes that water the air are the [Climate](#topic:climate) stage's own estimate, not these.
- A channel runs to one neighbour, so a river splits only in a delta, and only at the sea: inland deltas such as the Okavango are not made.
- Lake evaporation depends on temperature, daylight and rainfall alone, not on wind, cloud or the lake's depth.

## Parameters

### rivers.minCatchment

The discharge a cell needs before it counts as a river, given as the catchment that would supply it: the area, in square degrees, of land shedding the reference runoff of 450 mm a year. Wet land supplies that much water from a smaller area and dry land needs a larger one, so rivers start closer to the divides in rainy regions. Lower values give denser networks of small streams; higher values keep only the great rivers. It is independent of the size and resolution of the world. A square degree is about 12,400 km² at the equator. On a planet it counts for that much ground everywhere. On a region or a continent it is taken on the map, where it covers half as much ground at 60°, so for the same setting rivers are denser there. Rainfall ([Base rainfall](#climate.baseRainfall)), [Climate influence](#water.climateInfluence) and [Channel loss](#water.channelLoss) all change how many cells reach it.

### rivers.meander

How far rivers swing to either side as they meander, in grid cells. The swing grows with a river's size: a stream just big enough to show swings a quarter as far as a river carrying eight times as much water or more. It also falls with the slope, so lowland rivers swing the most and steep mountain streams about half as much. The wave repeats roughly every three to four cells, at uneven intervals. Rivers running down the relief skeleton's valleys follow the valley's channel and never meander. It changes only how rivers are drawn, and the valleys close zoom cuts along them: where the water goes, and how much, stays the same. At 0 rivers keep the path flow routing found, smoothed by [River smoothing passes](#rivers.smoothing).

### rivers.meandersOnGround

Measures bends along the ground, where a degree of longitude covers less and less distance towards the poles. Rivers then bend alike at every latitude, whichever way they run. Turned off, bends are measured in degrees, as they were in worlds saved earlier: far from the equator, rivers running east or west fold into tight zigzags and those running north or south straighten out. It is kept so that those worlds regenerate unchanged. It changes only how rivers are drawn, and the valleys close zoom cuts along them.

### rivers.deltaCatchment

How big a river must be at the sea to split into a delta, given like [Min catchment](#rivers.minCatchment) as the area of reference runoff supplying it. A delta also needs a low coast: its apex must stand no higher than 120 m. Bigger rivers start their delta further inland, a cell further for every doubling of their discharge, and branch more: one side branch at the threshold, two at four times it and three at sixteen times. A branch that finds no sea nearby is dropped. Lower values give more deltas, and more branches on each; 0 gives none.

### water.climateInfluence

How much rainfall and heat decide where water runs. At 1, each cell sheds the runoff its climate gives, dry ground takes water back from rivers, and lakes evaporate. At 0, every land cell sheds the same water and nothing evaporates, so discharge is the plain count of cells upstream: no river dries up, and every basin fills and overflows as a freshwater lake. In between, the two are blended. Lower it to get full rivers in deserts and lakes in every hollow; it scales both [Channel loss](#water.channelLoss) and lake evaporation.

### water.channelLoss

How fast rivers lose water to dry ground. Where rain falls short of potential evaporation, the square root of a river's discharge falls by this much for every cell it crosses, scaled by how dry the ground is. Because it is the square root that falls, a river with a hundred times the water crosses ten times as far, so great rivers last longest, as wide channels fed from far away do in reality. Higher values make more rivers dry up into sinks before they reach the sea, and more reaches intermittent; at 0, rivers lose nothing on the way, though desert land still sheds little water. It has no effect on wet ground, nor when [Climate influence](#water.climateInfluence) is 0.
