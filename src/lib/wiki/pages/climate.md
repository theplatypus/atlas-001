# Climate

## In the real world

A planet's climate starts with sunlight. Averaged over a year, the equator receives about 2.4 times as much energy per square metre as the poles. If every latitude simply radiated away what it absorbed, the tropics would be scorching and the poles far colder than they are. They are not, because the atmosphere and the oceans carry an enormous amount of heat poleward, roughly five petawatts at mid-latitudes, and narrow the gap ([NASA Earth Observatory: Earth's energy budget](https://earthobservatory.nasa.gov/features/EnergyBalance)).

The **axial tilt**, or obliquity, decides how that sunlight is shared out. Earth's axis leans 23.4° from the perpendicular to its orbit, which gives seasons and softens the equator-to-pole contrast. A planet with no tilt has the steepest possible gradient. At about 54.7° every latitude receives the same total over the year, and beyond that the poles receive more than the equator ([Axial tilt](https://en.wikipedia.org/wiki/Axial_tilt)). The shape of the orbit matters too: its **eccentricity** and the season of closest approach (**perihelion**) are, with the tilt, the three [Milankovitch cycles](https://en.wikipedia.org/wiki/Milankovitch_cycles) that pace Earth's ice ages.

Ice makes cold places colder. Snow and sea ice reflect most of the sunlight that reaches them where open ocean absorbs nearly all of it, so a frozen latitude loses more of what little warmth it gets. This [ice–albedo feedback](https://en.wikipedia.org/wiki/Ice%E2%80%93albedo_feedback) accounts for much of how cold the poles are.

Air cools as it rises, by about 6.5 °C per kilometre on average: the **lapse rate** ([Lapse rate](https://en.wikipedia.org/wiki/Lapse_rate)). Moist air cools more slowly than dry air, because condensing water releases heat. This is why mountains carry snow at the equator, and why the tree line sits higher on a wet slope than on a dry one.

Rain depends on two things: how much water the air holds, and whether it is rising. Warm air holds far more water than cold air, about 7 % more per degree ([Clausius–Clapeyron relation](https://en.wikipedia.org/wiki/Clausius%E2%80%93Clapeyron_relation)), which is most of the reason the tropics are wet and the poles are deserts. Rising air cools and its water condenses; sinking air warms and dries. The atmosphere overturns in three cells per hemisphere ([Atmospheric circulation](https://en.wikipedia.org/wiki/Atmospheric_circulation)):

- air rises at the equator, in the intertropical convergence zone, which is the rainiest belt on Earth;
- it sinks around 30°, under the subtropical highs, where the Sahara, Arabia and the Australian outback lie ([Hadley cell](https://en.wikipedia.org/wiki/Hadley_cell));
- it rises again near 60°, along the polar front, which brings the storm track of the wet temperate belt;
- it sinks over the poles, which are dry.

The surface winds follow the cells: easterly trade winds in the tropics, westerlies in the mid-latitudes and polar easterlies beyond 60°. Air blowing in from the sea brings water. Where it meets a mountain range it is forced up ([orographic lift](https://en.wikipedia.org/wiki/Orographic_lift)) and rains on the windward side, then comes down the far side dry, leaving a [rain shadow](https://en.wikipedia.org/wiki/Rain_shadow) such as the Atacama behind the Andes or the Great Basin behind the Sierra Nevada.

![Moist air from the sea rises over a range, rains on the windward slope and descends dry on the lee side](img/rain-shadow.svg 'A rain shadow: the windward slope is soaked, the lee side is dry.')

Finally, the sea moderates the seasons. Water stores heat in a mixed surface layer tens of metres deep, while land warms and cools only in its top few metres. A coast therefore has mild winters and cool summers, and a continental interior has hot summers and bitter winters, even at the same latitude: compare Dublin's mild winters with Moscow's ([Continental climate](https://en.wikipedia.org/wiki/Continental_climate), [Oceanic climate](https://en.wikipedia.org/wiki/Oceanic_climate)).

### Further reading

- [Global atmospheric circulations](https://www.noaa.gov/jetstream/global/global-atmospheric-circulations), NOAA JetStream.
- [Climate model](https://en.wikipedia.org/wiki/Climate_model), from the simple energy-balance models this stage resembles to full simulations.
- [Köppen climate classification](https://en.wikipedia.org/wiki/K%C3%B6ppen_climate_classification), how temperature and rainfall combine into climate types.

## How the generator does it

The **Climate** stage turns the elevation into fields on the map grid: annual mean temperature, summer and winter temperatures, the length of the growing season, annual rainfall, and potential evaporation, which is how much water the air could take in a year from ground that never dries. It also gives each region its averages. Its results feed [Biomes](#topic:biomes) and the water balance of [Rivers & lakes](#topic:rivers).

**Temperature.**

1. The annual sunlight at each latitude follows from the axial tilt, with a closed formula used in energy-balance models.
2. The stage solves a temperature profile in which each latitude absorbs what its sunlight and its reflectance allow. Frozen latitudes are made more reflective, which is a one-dimensional ice–albedo feedback. Heat transport then pulls every latitude part of the way towards the planet's mean temperature.
3. The profile is scaled to the mean temperature you set, roughened by a little noise so isotherms are not straight lines, and cooled with height at a lapse rate that is lower where the air is wet.

**Rain.**

1. Air is walked along each parallel with the prevailing wind: westward below 30°, eastward between 30° and 60°, westward beyond. Right at the poles, where east and west mean nothing, all directions are averaged.
2. Over water it loads moisture towards what air at that temperature can hold.
3. Over land it rains a share of what it carries at every step, more where the ground climbs. It loses moisture as it goes, and much more when it climbs above any ridge it has already crossed.
4. A rain multiplier for the latitude, from the three-cell overturning, makes the wet and dry belts.
5. Eddies then blur rainfall across latitudes only, so neighbouring rows don't keep separate histories.
6. With [Conserve moisture](#climate.conserveMoisture) on, the air is walked again to settle the rainfall, and keeps an account of its water. The rain on each cell is the water the air loses there; the sea and the lakes add what evaporates from them; the land returns part of its own evaporation. The temperatures keep the first walk's rain.

**Evaporation.** Each month gets a temperature, on a smooth curve between the coldest and the warmest, and the hours of daylight of its latitude. [Thornthwaite's formula](https://en.wikipedia.org/wiki/Potential_evaporation) turns them into millimetres, and the twelve months are added up. A month that stays frozen adds nothing.

**Seasons.**

1. The same walk measures how far each place is from the sea along the wind.
2. The seasonal swing in sunlight, including the orbit's eccentricity and perihelion, is filtered through the heat capacity of the surface: deep for ocean, shallow for land, blended near coasts.
3. That gives a summer and a winter around an unchanged annual mean.

**Shortcuts.** This is not an atmospheric simulation.

- There is one pass along each row with a fixed wind. Air pressure, monsoons, ocean currents, cloud and weather are not modelled, and the rain never feeds back on the temperature.
- Snow on land does not brighten the surface. That is why the deep continental interiors come out milder than the real Siberia.
- The lakes that water the air are foreseen rather than read. The stage that settles them needs the climate first, so the climate works them out by the same rule from the rain there would be without lakes. On a continent, the lakes on the map can cover half as much again as the foreseen ones, or half as much.
- The air over warm open water is taken to hold less where it sinks, which is what keeps the subtropics dry. In reality sinking air caps a shallow moist layer, the trade-wind inversion.
- Evaporation is worked out from temperature and daylight alone. Wind and dry air raise it in reality, so hot deserts come out low.
- Winds blow only east or west. A range running east to west casts no rain shadow, where on Earth the rain would come round it from the north or south.

## Parameters

### climate.meanTemperature

The planet's average temperature at sea level, which stands for solar output and greenhouse effect together. It shifts every place up or down by the same amount and leaves the contrasts alone: the gradient between latitudes, the cooling with altitude and the seasons keep their size. Earth's is about 15 °C. Warmer air also carries more water, so a warm world is a wetter one.

### climate.axialTilt

How far the planet's axis leans. It sets both the yearly contrast between equator and poles and the strength of the seasons. At 0° there are no seasons and the gradient is steepest. Earth's 23.4° gives moderate seasons. At 54.7° every latitude gets the same sunlight over a year, and beyond that the poles are warmer on average than the equator, with extreme seasons. Pair a high tilt with a large [Seasonal damping](#climate.seasonalDamping) to keep the seasons survivable.

### climate.eccentricity

How stretched the orbit is: 0 is a circle and Earth is 0.0167. On an eccentric orbit the planet is closer to its star for part of the year and moves faster then, so one hemisphere gets a short, intense summer and a long winter while the other gets the opposite. It does nothing to the annual mean. Its effect depends on [Perihelion](#climate.perihelion).

### climate.perihelion

When in the year the planet passes closest to its star, as an angle measured from the northern spring equinox. At 270° closest approach falls at the northern winter solstice, as on Earth today (about 283°): northern winters are slightly milder and southern summers slightly fiercer. At 90° it is the reverse. It has no effect on a circular orbit.

### climate.heatTransport

How much of the contrast between latitudes the atmosphere and oceans even out. At 0 each latitude sits at the temperature its own sunlight gives, with frozen poles and a hot equator. At 1 the planet is the same temperature everywhere. Fitted to Earth's observed temperatures by latitude it comes out near a third. Lower values widen the polar ice and the tropical belts; higher values give a planet of temperate climates from pole to pole.

### climate.lapseRate

How quickly it cools with altitude, for air of average moisture. The stage lowers it in wet air and raises it in dry air, as condensation does in reality, so a wet windward slope stays warm higher up than the dry side of the same ridge. Earth's average is 6.5 °C/km. Raise it to bring snow lines and tree lines down the mountains, and lower it to let forests climb higher.

### climate.microclimate

How much slope, exposure and other detail too small for a map cell vary the temperature. At 0 temperature is an exact function of latitude, height and rain, so biome boundaries on a mountain follow contour lines in clean rings. Higher values add a fine pattern that roughens those boundaries, as sunny and shaded slopes do in reality.

### climate.temperatureNoise

The size of the large-scale irregularities added to the latitude bands. Without it, isotherms run as straight lines across the map, and so do the boundaries of tundra, forest and desert on flat ground. A few degrees, like Earth's departures from zonal symmetry, is enough to bend them convincingly. Its pattern's size is [Temperature noise scale](#climate.temperatureNoiseScale).

### climate.temperatureNoiseScale

The size of the temperature irregularities, in degrees of latitude and longitude. Small values give a blotchy patchwork; large values bend the bands in broad sweeps over thousands of kilometres. It only matters when [Temperature noise](#climate.temperatureNoise) is above zero.

### climate.baseRainfall

The yearly rain that air saturated at 15 °C drops on flat land, before the latitude belts and the distance from the sea adjust it. It sets the overall wetness of the world, and every other rain parameter scales from it. Warmer air carries more than this and cold air less, so the tropics are wetter and polar coasts drier than the figure suggests. Lower it for a drier world with more desert and grassland; raise it for more forest and fuller [Rivers & lakes](#topic:rivers).

### climate.circulationStrength

How strongly the three cells of the atmosphere overturn, which is how pronounced the wet and dry belts are. At 0 there are no belts and rainfall depends only on temperature and on the distance from the sea. The wettest belts get e^(2 × strength) times the rain of the driest, so at the default the equator and the 60° storm tracks are about three times rainier than the subtropical deserts around 30°. Raise it for sharper desert belts and wetter rainforests.

### climate.orographicRainfall

The extra rain that falls for every kilometre the air climbs. It is what soaks windward slopes, and what makes a coastal range the wettest place on a continent. At 0 mountains get no more rain than plains, though they still dry the air passing over them through [Orographic drying](#climate.orographicDrying). It is not used while [Conserve moisture](#climate.conserveMoisture) is on: the rain on a slope is then the water the climb takes from the air, which Orographic drying sets.

### climate.dryingPerDegree

The share of its moisture an air mass loses for every degree it travels over land, scaled by whether the air is rising there. Higher values leave continental interiors drier; at 0 air crosses any continent without drying, apart from what mountains take. It works with [Evaporation per degree](#climate.evaporationPerDegree), which refills the air over water.

### climate.orographicDrying

The extra moisture lost for every kilometre the air climbs above anything it has crossed since it left the sea. This is what leaves a rain shadow behind a range. Only new height counts: once a range has wrung the air out, a second range of the same height takes nothing more. Raise it for starker deserts behind mountains. While [Conserve moisture](#climate.conserveMoisture) is on, the water a climb takes falls on the slope, so raising it also soaks the windward side.

### climate.evaporationPerDegree

How quickly air takes moisture back up as it crosses open water. High values recharge the air over even a narrow sea, so islands and opposite coasts are wet; low values mean air needs a wide ocean to recover after crossing a continent, and inland seas give little rain to their shores.

### climate.moistureMixing

How far eddies mix air between latitudes, in degrees. Since the wind walks each row of the map on its own, two neighbouring rows can end up with very different air if their land differs a little; without mixing that shows as thin east–west streaks of rain. A degree or two removes the streaks; much more starts blurring real contrasts between the wet and dry belts.

### climate.conserveMoisture

Whether the air keeps an account of its water. On, the rain that falls on a place is exactly the water the air passing over it loses there, the sea and the lakes add what evaporates from them, and the land gives part of its rain back ([Recycling](#climate.recycling)). A large lake then waters the land downwind of it, and a coast that takes most of the rain leaves less for the interior. Off, rain and drying are two separate rates that need not agree, as in worlds made before this setting existed.

### climate.recycling

How much of the water that evaporates from the land, from its soil and its plants, goes back into the air to fall again further on. At 0 all the rain of a continent comes straight from the sea. Higher values carry rain deeper inland, as the Amazon forest does for the land to its west. It only matters while [Conserve moisture](#climate.conserveMoisture) is on.

### climate.evaporationModel

How the stage works out how much water the air could take from wet ground in a year. **Seasonal** adds up the twelve months, each from its own temperature and its hours of daylight, so a place with hot summers loses more than an even one with the same yearly mean, and months that never thaw lose nothing. **Mean temperature** reads the yearly mean alone, as in worlds made before this setting existed. More evaporation means less water in the rivers and smaller lakes, more of them closed and salt.

### climate.seasonalDamping

How strongly the planet resists a seasonal temperature swing, combining radiation to space with heat carried away by the atmosphere. Lower values give wilder seasons everywhere, coasts included; higher values flatten them. It is the counterpart to the heat capacities ([Ocean mixed layer](#climate.oceanHeatDepth), [Land heat depth](#climate.landHeatDepth)), which decide how far behind the sunlight a place lags and how much of the swing it feels.

### climate.oceanHeatDepth

The depth of seawater that takes part in the seasonal cycle, from a few tens of metres to about a hundred on Earth. A deep layer swings only a little and lags months behind the sunlight, so oceans and the coasts they reach have mild seasons that peak late. A shallow layer makes the sea follow the seasons almost as closely as land.

### climate.landHeatDepth

The heat capacity of the ground and the air above it, as an equivalent depth of water. Land holds little heat, so its temperature follows the sunlight closely. Small values give continental interiors scorching summers and bitter winters; large values make land behave more like sea.

### climate.maritimeReach

How far inland the sea keeps the seasons mild, measured along the wind in degrees. A coast the wind blows onto from the sea stays oceanic for this distance before the continental climate takes over; a coast with the wind blowing offshore is continental almost to the water's edge. Raise it for broad oceanic belts like western Europe's; lower it for sharp contrasts between coast and interior.
