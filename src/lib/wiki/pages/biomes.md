# Biomes

## In the real world

A [biome](https://en.wikipedia.org/wiki/Biome) is a large community of plants and animals shaped by a shared climate: tundra, taiga, savanna, rainforest. The idea is that similar climates grow vegetation of a similar build wherever they occur, whatever species happen to live there: the cacti of American deserts and the succulent euphorbias of African ones are unrelated, but they look alike because they solve the same problem.

Two numbers go a long way towards predicting which biome a place has: how warm it is and how wet it is. The American ecologist [Robert Whittaker](https://en.wikipedia.org/wiki/Robert_Whittaker_%28ecologist%29) classified biomes on exactly those two factors, annual mean temperature and annual precipitation, and his chart of the world's biomes on those two axes, from his textbook _Communities and Ecosystems_, is still widely reproduced. It is roughly a triangle: warm places range from desert to rainforest, but cold places are never very wet, because cold air holds little water (see [Climate](#topic:climate)).

[Leslie Holdridge](https://en.wikipedia.org/wiki/Holdridge_life_zones) published a finer scheme in 1947, updated in 1967. It uses **biotemperature**, a temperature reckoned over the growing season, together with precipitation and the ratio of potential evapotranspiration to precipitation, and is usually drawn as hexagons in a triangular frame. That third axis matters: [evapotranspiration](https://en.wikipedia.org/wiki/Evapotranspiration), the water that evaporation and plants return to the air, rises with temperature. The same 300 mm of rain keeps Arctic tundra damp and leaves a tropical plain a desert.

The [Köppen climate classification](https://en.wikipedia.org/wiki/K%C3%B6ppen_climate_classification) was designed by a botanist around the main types of vegetation, and its boundaries are worth knowing because they are drawn on the seasons rather than the annual mean:

- **Ice cap** where every month averages below 0 °C; **tundra** where the warmest month is between 0 and 10 °C. The 10 °C warmest month stands in for the polar [tree line](https://en.wikipedia.org/wiki/Tree_line), beyond which summers are too short and cool for trees. Physiologically, the tree line follows a growing-season mean of about 6 °C.
- **Continental** climates, with their boreal forest or [taiga](https://en.wikipedia.org/wiki/Taiga), are separated from temperate ones by the coldest month: below 0 °C, or −3 °C as Köppen originally drew it. What separates an oak forest from a spruce forest is how cold the winter gets, not the yearly average.
- **Arid** climates are defined against a threshold that rises with heat: 20 mm for every degree of annual mean temperature, plus an allowance when the rain falls in summer. Below half the threshold is desert, between half and the full threshold is semi-arid [steppe](https://en.wikipedia.org/wiki/Steppe).

Real boundaries between biomes are not lines. The zone where two communities meet and mix is an [ecotone](https://en.wikipedia.org/wiki/Ecotone), and it can be wide: the forest–tundra transition in north-western Canada averages about 145 km across, with stunted trees along rivers and in sheltered spots and open tundra between. Climate is not the whole story either. Soil, fire, grazing animals, history and people all move the boundaries, and a biome map usually shows the [potential natural vegetation](https://en.wikipedia.org/wiki/Potential_natural_vegetation), what would grow without human intervention, rather than the fields and towns that are actually there.

### Further reading

- [Mission: Biomes](https://earthobservatory.nasa.gov/biome), NASA Earth Observatory: a tour of the major biomes and their climates.
- [Holdridge life zones](https://en.wikipedia.org/wiki/Holdridge_life_zones), the classification that adds evapotranspiration to temperature and rain.
- [Ecoregion](https://en.wikipedia.org/wiki/Ecoregion), the finer, species-based division of the land that conservation maps use.

## How the generator does it

Two stages make the biomes. **Biomes** classifies every cell and region from the climate; **Biome map** traces the result as vector shapes for the map. Both run after **Climate**, and they are the only stages the biome parameters rerun: shifting the biomes does not touch the temperature, the rain or the rivers.

**Classification.** The **Biomes** stage reads four climate fields for each cell: annual mean temperature, warmest-month and coldest-month temperatures, and annual rainfall. Whether a cell is land comes from the elevation. Then it walks down a short list of rules, close to Whittaker's diagram, with the cold end taken from Köppen:

1. **Sea.** Water is sea ice if its coldest month is below −2 °C, otherwise ocean.
2. **No summer.** Land whose warmest month stays below 0 °C is ice sheet.
3. **No warm season for trees.** Below a warmest month of 10 °C, the tree line, land is tundra, or cold desert if it is dry. "Dry" here is a line that rises 20 mm for every degree of the warmest month, with a floor of 30 mm, in the spirit of Köppen's arid threshold, so the cold, dry Arctic stays tundra instead of counting as desert.
4. **Cold winters.** Where the coldest month is below −3 °C the forest is boreal: cold desert below half that same dryness line, grassland up to the line, taiga above it.
5. **Temperate.** Otherwise, below an annual mean of 20 °C: desert under 250 mm, grassland under 600 mm, temperate forest under 1,400 mm, temperate rainforest above.
6. **Tropical.** Above an annual mean of 20 °C: desert under 250 mm, savanna under 700 mm, tropical seasonal forest under 1,800 mm, tropical rainforest above.

![A chart of annual mean temperature against annual rainfall, divided into the generator's eleven land biomes](img/whittaker.svg "The generator's land biomes on Whittaker's axes, drawn from its own rules with summer and winter taken as 10 °C either side of the annual mean. Other seasons move the cold boundaries. Unlike Whittaker's original, which is a triangle, every combination gets a biome, even cold and wet ones the climate rarely makes.")

Elevation is not a rule of its own. The climate already cools high ground through the [lapse rate](#climate.lapseRate), so a mountain turns to tundra and then ice on its own, at the height where its summer gets too cool, and its biomes can never disagree with its temperature.

**Regions.** Each land region takes the land biome that covers most of its land, counted over the cells inside its polygon and weighted by the ground each cell covers, since cells are not all the same size. A region with no land to count, at sea, is classified from its mean climate instead. With [Biome borders](#biomes.shapes) set to follow regions, that choice is written back into every land cell, so the map, the place details and everything else agree that biomes change only at region borders.

**Drawing.** The **Biome map** stage turns the field of categories into smooth shapes. Each biome becomes a score, its share of the land within a short distance, and its outline is traced where it ties with the strongest other biome, so neighbours meet with no gap and no overlap. Land biomes run a little way out to sea and the water drawn by **Coastline** covers them, which stops every biome exactly at the shore. Patches too small for the smoothing are dropped from the map but stay in the biome field. Its parameters are on the [Map drawing](#topic:drawing) page.

**Shortcuts.** This is a lookup table, not an ecosystem.

- Boundaries are sharp thresholds. There are no ecotones: a cell is forest or tundra, never something in between.
- Rainfall is measured against evaporation only at the cold end. In temperate and tropical climates the desert line is a fixed 250 mm, whether the place is mild or scorching.
- When the rain falls does not count. There is no Mediterranean shrubland, with its dry summers, and no monsoon forest distinct from other seasonal forest.
- Soil, fire, grazing and people play no part: the map is potential natural vegetation.
- Rivers and lakes do not water their banks. A great river crossing a desert runs through desert, with no ribbon of green along it.
- There are thirteen biomes, eleven of them on land. Mountains have no alpine biome of their own; they borrow tundra and ice from the poles.

## Parameters

### biomes.temperatureBias

Added to the temperature before the biomes are chosen, without changing the climate itself. It shifts the annual mean, the warmest month and the coldest month alike, so it moves the whole seasonal cycle: a positive value pushes the tree line poleward and up the mountains, shrinks ice sheets, tundra and sea ice, and lets tropical biomes spread past their usual latitudes. Negative values do the opposite. Because the cold-end dryness line rises with summer warmth, warming a dry polar coast can turn its tundra into cold desert. To change the climate itself, with its rain and rivers, use [Mean temperature](#climate.meanTemperature) instead.

### biomes.moistureBias

Added to the annual rainfall before classifying, in millimetres, while the climate and the rivers keep the real figure. Positive values give a lusher world, negative a drier one. Since it is a fixed amount rather than a share, it matters most where rain is scarce: a couple of hundred millimetres can turn a desert into grassland, but barely moves the line between seasonal forest and rainforest. To make the world really wetter, with fuller [Rivers & lakes](#topic:rivers), raise [Base rainfall](#climate.baseRainfall) instead.

### biomes.shapes

Where biome borders run. Cell by cell, the default, classifies each cell from its own climate, so biomes follow the isotherms and rainfall wherever they go, and a mountain shows rings of forest, tundra and ice. Follow regions gives each region the biome most of its land is, so biomes change only at region borders, which suits maps where a region should have one character. Sea ice follows the cold either way. With regions, the size and shape of the patches come from [Control points](#controlPoints.count), [Border curvature](#regions.curvature) and [Border noise](#regions.borderNoise); [Biome shape smoothing](#biomeMap.smoothing) still rounds the outlines on the map.
