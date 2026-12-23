# Terrain texture

## In the real world

Real terrain is rough at every scale, and many natural surfaces show a statistical self-similarity: a small piece looks much like a larger one. Benoit Mandelbrot first proposed modelling Earth's rough surfaces as fractional Brownian motion, a random surface whose roughness looks the same as you zoom in ([Fractal landscape](https://en.wikipedia.org/wiki/Fractal_landscape)).

The same source is careful about the limits. Real landscapes behave fractally over only a few orders of magnitude, and differently from place to place: a sandy beach does not have the statistics of a mountain range. They have very few closed hollows, most of them lakes, where a fractal surface has as many pits as peaks. And they carry the marks of water and ice flowing over them, which no simple fractal produces.

That is why geographers divide continents into **physiographic provinces**, regions with a characteristic relief and often their own rocks and structure. In eastern North America the flat Atlantic Coastal Plain, the rolling Piedmont, the Blue Ridge Mountains and the Appalachian Plateau sit side by side, each with its own texture ([Physiographic province](https://en.wikipedia.org/wiki/Physiographic_province)).

Some of that texture comes from the rock itself. Where flat-lying soft layers are capped by a hard one, erosion leaves flat tops bounded by steep cliffs: a **mesa**, or a tableland when it is broad ([Mesa](https://en.wikipedia.org/wiki/Mesa)). Stacked layers of different hardness make a whole stairway of cliffs and benches, like the Grand Staircase that climbs north from the Grand Canyon to Bryce Canyon ([Grand Staircase](https://en.wikipedia.org/wiki/Grand_Staircase)).

The sea floor has its own shapes. Earth's elevations cluster around two levels, the continents and the ocean floor, which is thought to come from continental crust being lighter than oceanic crust ([Hypsometry](https://en.wikipedia.org/wiki/Hypsometry)). Off most coasts, a **continental shelf** about 80 km wide on average runs out under shallow water to a break at a remarkably uniform depth of about 140 m, then drops down the continental slope. Some coasts have almost no shelf, notably where a plate dives under the continent just offshore, as off Chile ([Continental shelf](https://en.wikipedia.org/wiki/Continental_shelf)). Beyond lie the abyssal plains, between 3,000 and 6,000 m deep and among the flattest places on Earth ([Abyssal plain](https://en.wikipedia.org/wiki/Abyssal_plain)).

**Procedural noise** is how computer graphics imitates that roughness. Ken Perlin developed his gradient noise in 1983, published it in 1985 and later won an Academy Award for it ([Perlin noise](https://en.wikipedia.org/wiki/Perlin_noise)). In 2001 he followed it with simplex noise, which is cheaper and has fewer directional artefacts ([Simplex noise](https://en.wikipedia.org/wiki/Simplex_noise)). One layer of noise is a smooth swell of a single size. Fractal noise, called fBm after fractional Brownian motion, adds several layers, or **octaves**. Each is finer than the last by a factor called the **lacunarity** and weaker by a factor called the **persistence**, or gain. With the common choice of a persistence of 0.5 and a lacunarity of 2, a mountain twice as high is also twice as wide, which suits terrain ([Inigo Quilez: fBm](https://iquilezles.org/articles/fbm/)).

![Four wave rows, each finer and weaker than the one above, add up to a rough profile](img/octaves.svg 'Fractal noise: each octave is finer by the lacunarity and weaker by the persistence, and their sum is rough at every scale.')

A few tricks shape raw noise into landforms ([Red Blob Games: Making maps with noise functions](https://www.redblobgames.com/maps/terrain-from-noise/)). Folding noise about zero turns rounded hills into sharp **ridges**. Raising the height to a power above 1 pushes middle elevations down into broad, flat valleys, which is called **redistribution**. Rounding the height to a few levels makes **terraces**. **Domain warping** distorts the position at which the noise is read with another noise, which bends and stretches its features ([Inigo Quilez: Domain warping](https://iquilezles.org/articles/warp/)).

### Further reading

- [Fractal Brownian Motion](https://thebookofshaders.com/13/), an interactive chapter of The Book of Shaders.
- [Brownian surface](https://en.wikipedia.org/wiki/Brownian_surface), the mathematics behind fBm terrain.
- [Continental margin](https://en.wikipedia.org/wiki/Continental_margin), from shelf to slope to abyssal plain.

## How the generator does it

The **Elevation** stage builds the height field from the coastline of the [Land & sea](#topic:land) topic, the uplift of [Plates & mountains](#topic:plates) and the volcanoes of [Volcanoes & islands](#topic:volcanoes). This topic is the part that comes from noise: hills, uplands, plateaus, the shape of the coasts and the depth of the sea.

The stage draws on seven separate noise channels, each seeded on its own: relief, crests, provinces, sea basins, micro-relief and two for warping. The noise is simplex noise. On a whole-planet world it is read on a sphere, so there is no seam at the antimeridian and no pinching at the poles. Sizes are in world units, which are degrees: on a globe, one unit is one degree of arc.

These terrain noise settings are separate from the continent noise of the land mask ([Continent noise scale](#landMask.noiseScale) and its octaves, persistence and lacunarity), which only decides where land and sea are. The terrain noise decides how high the land stands and how deep the sea is, within the coastline the land mask has drawn.

**On land**, at every point:

1. **Warp.** The point at which the noise is read is pushed aside by two smooth noises, which bends ridges and valleys out of their round, blobby noise shapes.
2. **Province.** A coarse noise of at most three octaves decides whether this place is calm or rugged. Its middle values are stretched apart so provinces come out distinctly calm or rough rather than all mildly average. With plates, a belt of uplift is rugged ground whatever the noise says, and away from belts the noise provinces are damped towards plains.
3. **Relief.** Fractal noise is blended towards ridged noise, more so the more rugged the province. A calm province keeps less of the relief: less height, and a lower persistence, so its fine octaves fade away. That second part is what makes flat ground. With a persistence of 0.5 and a lacunarity of 2 every octave adds the same amount of slope, so shrinking the height alone would leave the land just as bumpy.
4. **Shaping.** The relief is lifted onto a floor, raised to the redistribution exponent, then terraced, but only in calm provinces.
5. **Height.** The result is scaled to [Upland relief](#height.baseRelief) and multiplied by a ramp that rises from 0 at the shore. The ramp is longer in calm provinces and shorter in rugged ones.
6. **Micro-relief.** Low rises are added, strongest on plains and nothing at the shore itself.
7. **Mountains.** The ranges, rifts, volcanoes and old ranges of [Plates & mountains](#topic:plates) are added last, after the terracing, so plateaus never flatten them.

Everything but the micro-relief changes slowly, so it is worked out on a grid of half the resolution and read between its points. The micro-relief is added cell by cell. Land of the land mask always stays above the sea. Inside mountain ranges, the [Valleys & erosion](#topic:valleys) topic's relief skeleton then cuts valleys and ridges into this height.

**At sea**, the depth rises from nothing at the shore to the basin floor across the [Shelf width](#height.shelfWidth). The basin floor lies between about a third of [Max depth](#height.maxDepth) and all of it, set by a basin noise that uses the terrain noise settings and the warp. Ridges, arcs and trenches from the plates, and volcanoes and drowned coastal relief from [Volcanoes & islands](#topic:volcanoes), are laid on top.

**Shortcuts.** This is shaped noise, not geology.

- No rock is modelled. Plateaus come from terracing the height, not from hard layers, so their steps are level everywhere and never tilt with the strata.
- Apart from the provinces, the statistics are the same everywhere. The noise has as many closed hollows as peaks; only the relief skeleton cuts valleys, in the mountains. Sediment fills some of the hollows ([Deposition](#height.deposition)), and the rest are left to the drainage stages of [Valleys & erosion](#topic:valleys) and [Rivers & lakes](#topic:rivers).
- Ridges are a sum of folded noise octaves. They do not branch like real drainage divides.
- The shelf is a smooth ramp to the basin floor, with no flat shelf, sharp break or continental slope, and the deep sea floor has no abyssal hills, fracture zones or sediment.

## Parameters

### height.baseRelief

Height of hills and plateaus away from plate boundaries: the relief the noise makes on its own, before any mountain is added. Calm provinces stay low plains whatever it is, since they keep little of the relief; rugged provinces use most of it. It is independent of the peaks: raising [Max elevation](#height.maxElevation) makes the ranges taller but leaves the uplands where they are, and it can never exceed that maximum. It also scales the drowned relief that rises into [Coastal islands](#height.coastalIslands), and how far a rift sinks the land.

### height.reliefVariation

The contrast between calm and rugged provinces. A calm province keeps only part of the relief's height and fine detail, and this sets how small that part is: at 1 the calmest provinces are nearly flat plains, at 0 every province keeps the full relief. Even at 0 the provinces still decide where ridges form, where terraces form and how fast the land rises from the coast, so the terrain is uniform in height but not in character. Where the provinces lie is [Province scale](#height.reliefScale).

### height.redistribution

An exponent on the land's height, after the noise and before terracing. Above 1 it pushes middle heights down: plains broaden and only the highest relief stays high, so peaks become rare. Below 1 it lifts middle heights towards the top, giving high rolling uplands and broad plateaus. At 1 the noise is left as it is. It shapes the uplands only, not the ranges the plates add.

### height.microRelief

Low rises and hollows over the land, by default a few tens of metres high, strongest on plains and nothing at the shore itself. They only ever raise the ground. On a plain they steer water into shallow valleys where streams gather into networks. Calm provinces lose their fine octaves, so without micro-relief a coastal plain is an even ramp, and water on it runs down in rows of parallel streams that never meet. Their width is [Micro-relief size](#height.microScale); see [Rivers & lakes](#topic:rivers) for what they drain into.

### height.reliefScale

The size of the calm and rugged provinces, in world units. Small values give a patchwork of plains and hill country a few degrees across; large values give whole lowland basins and highland blocks spanning a continent. Provinces are coarse on purpose, at most three octaves, since they decide what kind of terrain a place is, not its detail. With plates, the belts of uplift add rugged provinces of their own wherever they run ([Tectonic influence](#height.tectonicInfluence)).

### height.ridgeWeight

Blends rolling hills, from plain fractal noise, towards sharp ridged crests, from noise folded about zero. Ridges only form where the province is rugged: the blend is this weight times the province's roughness, so calm plains stay rounded whatever it is. At 0 rugged uplands are rounded hills; at 1 they are knife-edged crests and sharp ravines. The crests along plate ranges come from the same ridged noise whatever this weight is.

### height.terraceStrength

Steps calm provinces into flat-topped plateaus with steep risers between them, like mesas and tablelands. The strength fades to nothing in rugged provinces, so mountains are never stepped, and the ranges and volcanoes of the plates are laid on afterwards and stay smooth. At 0 there are no terraces; at 1 the calm ground snaps fully onto its levels. The number of levels is [Terrace steps](#height.terraceSteps). The steps are cut in the uplands' height before the coastal ramp, so they shrink towards the shore.

### height.terraceSteps

How many plateau levels terracing makes, spread evenly over the uplands' full range from the lowest ground to [Upland relief](#height.baseRelief). Few steps give a few broad, tall benches; many give a fine staircase of low ledges that reads as texture more than as plateaus. It only matters when [Terracing](#height.terraceStrength) is above 0.

### height.warpStrength

Displaces the point at which the noise is read, so hills and ranges stop looking like plain noise and bend, stretch and swirl instead. The value is roughly the largest displacement, in world units. At 0 the relief has the round, blobby look of raw noise. Moderate values give sinuous ridges and elongated valleys. Large values smear the terrain into marbled streaks. It moves the relief, the provinces and the sea basins together, but not the micro-relief or the plate belts. The size of the bends is [Warp scale](#height.warpScale).

### height.warpScale

The size of the bends domain warping makes, in world units. Small values make the relief wiggle on a fine scale, like crumpled paper; large values swing whole ranges and basins in broad curves. Pair it with [Domain warp](#height.warpStrength): a displacement much larger than the bends themselves folds features over on themselves. It only matters when domain warp is above 0.

### height.microScale

How wide the rises and hollows of [Micro-relief](#height.microRelief) are, in world units (degrees). The default of one degree makes rises a few cells across at the usual resolution. Smaller values give a finer dimpling, until it is finer than the grid can show; larger values give long, gentle swells that start to read as hills.

### height.coastFalloff

The distance over which land rises from the shore to its full height, in world units. The ramp is longer in calm provinces, up to 1.6 times this, and shorter in rugged ones, down to 0.4 times, so mountainous coasts rise quickly while plains run inland flat. Mountains and volcanoes on land rise within half the ramp, so a coastal range can stand close to the sea. Small values give abrupt coasts; large values give wide, low coastal plains.

### height.shelfWidth

The distance over which the sea floor drops from the shore to the basin floor, in world units. Narrow values give deep water close inshore, as off Chile; wide values give broad shallow seas, as around the North Sea or Siberia. It also sets where trenches reach full depth, at half this width, and the band where [Coastal islands](#height.coastalIslands) can rise, the inner half of the shelf.

### height.maxDepth

The depth of the deepest basin floor. The floor varies between about a third of this and all of it, by a basin noise that uses the terrain noise settings, so deep basins and shallower rises alternate across the ocean. Earth's abyssal plains lie at 3,000 to 6,000 m. Mid-ocean ridges and island arcs make the sea shallower than this; trenches, from [Trench depth](#height.trenchDepth), go deeper.

### height.noiseScale

The size of the largest features in the terrain noise, in world units: roughly the size of the swells of its first octave. Larger values give broader hills and wider uplands; smaller values give tighter, busier relief. It is distinct from [Continent noise scale](#landMask.noiseScale), which sizes the land masses themselves. It also limits the detail: the finer octaves must still be at least two cells wide, so a small scale leaves room for fewer of them.

### height.octaves

How many layers of finer detail the terrain noise adds, each finer by the [lacunarity](#height.lacunarity) and weaker by the [persistence](#height.persistence). One octave gives smooth, featureless swells; more add hills on the hills and gullies on the slopes. The provinces use at most three of them, so values below 3 also simplify the provinces. The grid caps it: octaves finer than two cells are dropped, since they could only add aliasing, and the pipeline panel notes when that happens. The land mask's own octaves are [Continent noise octaves](#landMask.octaves).

### height.persistence

How much each finer octave counts against the one before. Low values let the first octaves dominate, for smooth, rolling ground; high values keep the fine octaves strong, for rough, gravelly ground. At the default 0.5 with a lacunarity of 2, every octave adds the same amount of slope. Calm provinces lower it further, which is how they lose their fine detail and become plains ([Relief variation](#height.reliefVariation)). The land mask's own is [Continent noise persistence](#landMask.persistence).

### height.lacunarity

How much finer each octave is than the one before: at 2 each has half the wavelength of the last, which is where the name octave comes from. Higher values leave wider gaps between the scales of detail, so the relief looks like a few distinct sizes of bump laid over each other; values near 1 give octaves so alike that they blur together. Higher values also reach the grid's limit in fewer octaves. The land mask's own is [Continent noise lacunarity](#landMask.lacunarity).
