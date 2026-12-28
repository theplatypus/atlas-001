# Plates & mountains

## In the real world

Earth's rigid outer shell, the lithosphere, is broken into seven or eight major plates and many smaller ones, which ride on the hot, slowly flowing mantle beneath ([Plate tectonics](https://en.wikipedia.org/wiki/Plate_tectonics)). They move a few centimetres a year: from one to four at the Mid-Atlantic Ridge, about as fast as fingernails grow, to about sixteen for the Nazca plate off South America.

A rigid plate on a sphere cannot travel in a straight line. Every motion it can make is a rotation about an axis through the centre of the Earth, which meets the surface at the plate's **Euler pole**, and a plate's motion is completely described by that pole and a rate of rotation ([Plate reconstruction](https://en.wikipedia.org/wiki/Plate_reconstruction)). Points far from the pole move fastest; points near it barely move. So the speed, and even the direction, in which two plates meet changes along a single boundary.

What happens at a boundary depends on how the two plates move against each other and on the crust each side carries ([USGS: Understanding plate motions](https://pubs.usgs.gov/gip/dynamic/understanding.html)):

- **Converging, ocean against continent.** Oceanic lithosphere is denser than continental, so it sinks beneath it, which is called subduction. A deep trench forms offshore and a volcanic range rises on the continent: the Peru–Chile trench and the Andes ([Convergent boundary](https://en.wikipedia.org/wiki/Convergent_boundary)).
- **Converging, ocean against ocean.** The cooler, denser plate sinks under the other. A trench forms where it bends down, and a curved chain of volcanoes, an [island arc](https://en.wikipedia.org/wiki/Island_arc), rises on the plate that stays on top. The Mariana Trench, with a deepest known point of about 10,935 m, lies in front of the Mariana Islands ([Mariana Trench](https://en.wikipedia.org/wiki/Mariana_Trench)). Old, cold sea floor sinks deeper than young: the Peru–Chile trench, where young plate goes down, is around 7 to 8 km deep ([Oceanic trench](https://en.wikipedia.org/wiki/Oceanic_trench)).
- **Converging, continent against continent.** Neither side sinks easily, so the crust crumples and thickens into the highest ranges on Earth, as in the Himalayas, rising for the last 65 million years ([Orogeny](https://en.wikipedia.org/wiki/Orogeny)).
- **Separating, at sea.** New sea floor wells up along a mid-ocean ridge, typically about 2,600 m deep at its crest and about 2,000 m above the deepest parts of the basin around it ([Mid-ocean ridge](https://en.wikipedia.org/wiki/Mid-ocean_ridge)).
- **Separating, on land.** A continent pulled apart sinks along a central valley, often with raised shoulders on its flanks, as in the East African Rift ([Rift](https://en.wikipedia.org/wiki/Rift)).
- **Sliding past.** Plates that grind sideways along a transform fault build little relief: the San Andreas Fault is the best-known example on land ([Transform fault](https://en.wikipedia.org/wiki/Transform_fault)).

Mountains are only partly held up by the uplift itself. Thickened crust floats on the denser mantle on a low-density root, like an iceberg, and as a range erodes it rebounds a little and is eroded further ([Isostasy](https://en.wikipedia.org/wiki/Isostasy)).

When the uplift stops, erosion wins. The Appalachians were built in a series of orogenies beginning about 480 million years ago and once stood as high as the Alps; after some 240 million years of wear their highest peak, Mount Mitchell, reaches 2,037 m ([Appalachian Mountains](https://en.wikipedia.org/wiki/Appalachian_Mountains)). The Urals rose in a collision that lasted nearly 90 million years, from the late Carboniferous to the early Triassic, and are unusually well preserved for their age ([Ural Mountains](https://en.wikipedia.org/wiki/Ural_Mountains)). Such old ranges often mark a **suture**, the seam along which two former plates were welded together ([Suture](https://en.wikipedia.org/wiki/Suture_%28geology%29)). Oceans open and close again and again in what is called the [Wilson cycle](https://en.wikipedia.org/wiki/Wilson_cycle), so today's plates are only the latest set, and their continents carry the scars of the ones before.

### Further reading

- [This Dynamic Earth](https://pubs.usgs.gov/gip/dynamic/dynamic.html), the USGS introduction to plate tectonics.
- [List of tectonic plates](https://en.wikipedia.org/wiki/List_of_tectonic_plates), with major, minor and microplates and Peter Bird's PB2002 model.
- [Subduction](https://en.wikipedia.org/wiki/Subduction), why oceanic plates sink and what that builds.

## How the generator does it

The **Land mask** stage has already decided where land and sea are ([Land & sea](#topic:land)). The plates come after it and work with that coastline rather than creating it. Four stages then build the mountains.

**Plates.** The regions are grouped into plates.

1. Seed regions, one per plate, are picked at random but spread apart.
2. Every plate grows outwards from its seed across neighbouring regions at once, cheapest step first. Each plate grows at its own random pace and each step costs a little more or less at random, so plates come out in different sizes with ragged outlines that follow region borders. Crossing a coast costs extra, by [Coast affinity](#plates.coastAffinity).
3. A plate whose area is at least 35 % land is called continental, the others oceanic.
4. Each plate gets an Euler pole at a random place on the sphere, and a rotation rate that moves its centroid at 2 to 10 cm/yr, the range of Earth's plates. It also gets a random density rank. A plate's speed and heading can be edited by hand, and every stage after this one follows.

**Tectonics.** For every pair of neighbouring regions on different plates, the stage works out each plate's velocity at their border from its rotation. It then splits the difference into how fast the two close on each other and how fast they shear sideways. On the map a stretch of boundary is drawn as convergent or divergent when at least 35 % of its relative motion is head on, and as a transform otherwise.

The uplift is not switched by those labels but blended by the rates, reaching full strength at 6 cm/yr of closing or parting, so a boundary turning oblique fades from a range to a fault rather than stopping dead. The rates are averaged along the boundary over half a region spacing, so a range varies as smoothly as the plates' rotations do. The crust on each side is simply whether that region is land or sea, and it chooses the profile across the boundary:

- two continents colliding raise one broad range on both sides of the boundary;
- an ocean meeting a continent digs a trench on the sea side and raises a range set back inland on the land side;
- two oceans colliding dig a trench on the side of the plate with the higher density rank and raise an arc behind it on the other plate, with the separate cones of [Arc volcanoes](#height.arcVolcanoes);
- a continent pulling apart sinks into a rift valley between low shoulders;
- an ocean pulling apart rises into a mid-ocean ridge;
- sliding plates raise only a low ridge.

The widths come from [Belt width](#tectonics.beltWidth). Along each belt, a slow noise lifts some stretches into massifs and lowers others into passes. The result is an uplift field, positive in ranges, ridges and arcs and negative in trenches and rifts.

**Intra-plate relief.** Besides the hotspots of [Volcanoes & islands](#topic:volcanoes), this stage grows a second, older set of plates from the same regions, with seeds of its own and no regard for coasts. Their boundaries are the sutures, and they cut across today's continents. Along them, on land only, it lays broad ranges, broken by noise into separate stretches so that most of a suture's length is gaps, and faded out where an active belt already stands.

**Elevation.** The uplift becomes metres. On land, a range adds up to the difference between [Max elevation](#height.maxElevation) and [Upland relief](#height.baseRelief) on top of the uplands of [Terrain texture](#topic:terrain). The uplift is sharpened, so ranges stand at the core of a belt and fall away to foothills, and it takes about the strongest collisions to reach full height. The crests and passes along a range come from the same ridged noise as the uplands, so even at full uplift a crest reaches between about half and all of that height. Ranges rise steeply from the shore, within half the coast's falloff. Rifts sink the ground, but never below the sea. At sea, ridges and arcs make the water shallower and trenches add [Trench depth](#height.trenchDepth). Old ranges along the sutures get [Ancient range height](#height.ancientRelief), with rounded rather than sharp crests. Nothing goes above the maximum elevation.

The **Relief skeleton** stage, which runs before **Elevation** from the same terrain rules, then shapes those mountains on land: inside its domain the stored height is the skeleton's, with its valleys and ridges cut into the ranges ([Valleys & erosion](#topic:valleys)).

**Shortcuts.** This is a snapshot of plate motion, not a simulation of it.

- Nothing moves over time. The uplift comes from how fast plates meet today, not from how long they have been colliding, so a slow but ancient collision makes a low range.
- Land and sea come first and the plates follow them. On Earth, continents are where continental crust is, and that crust travels with its plate. Here a boundary's crust is just whether the region beside it is land or sea.
- Which of two oceanic plates sinks is decided by a random rank, not by the age and temperature of the sea floor.
- Plates are rigid and only rotate. There are no microplates, no deformation inside a plate, and no boundaries that break or jump.
- Heights are a formula of the uplift. There is no crust thickness, no isostasy and no rebound.
- The older plates are an unrelated random set, not the past that led to today's plates.

## Parameters

### plates.plateCount

How many plates the regions are grouped into. More plates mean more boundaries, and so more mountain ranges, trenches, ridges and rifts, each plate smaller and its boundaries closer together. Few plates give a world of broad calm interiors with a handful of long belts; many give a crowded patchwork of short ranges. A new world starts with a count that suits its size, about 15 for a whole planet, and it can never exceed the number of regions ([Regions](#controlPoints.count)). Plate sizes vary on their own, since each plate grows at a random pace.

### plates.coastAffinity

How strongly plate boundaries prefer to run along coasts. While plates grow, crossing from land to sea or back costs up to four times as much as staying on the same side. At 0 plates ignore the coastline, so boundaries cut through continents and collisions raise ranges deep inland. High values keep each continent on one plate and put more boundaries at the shore, where they raise coastal ranges like the Andes and dig trenches offshore. It also changes how many plates count as continental, since a plate needs 35 % land for that.

### height.tectonicInfluence

How strongly the plates shape the land. It does two things. Ranges, hotspot volcanoes, arc volcanoes and old ranges grow with it up to half influence, where they reach their full height; at 0 there are no mountains at all, only [Upland relief](#height.baseRelief). Across the whole range, it also sets how much the plates rather than noise decide where ground is rough, how deep trenches and rifts sink, and how much ridges and arcs shallow the sea. So values above one half leave the ranges' height alone but make the belts stand out more sharply from calm, flattened plains.

### height.maxElevation

Height of the highest peaks, reached only where plates collide hardest and the crest noise is at its highest. It is also a ceiling that nothing rises above. Raising it makes ranges taller, not the plains higher: what a range adds is the gap between this and [Upland relief](#height.baseRelief), so the uplands keep their height. Hotspot volcanoes and old ranges have heights of their own and do not follow it either. Earth's highest summit is close to 8,850 m, but few ranges come near it.

### tectonics.beltWidth

How wide mountain belts, trenches, ridges and rifts are, in region spacings, the typical distance between neighbouring regions' centres. Narrow belts give sharp, wall-like ranges and slot-like trenches; wide belts give broad mountain systems and gentle ocean ridges. A boundary's influence reaches up to three belt widths from it. It also sets how far an island arc stands behind its trench. The old ranges along sutures have their own width, [Suture width](#intraplate.sutureWidth).

### height.trenchDepth

Depth a full-strength subduction trench adds below the surrounding sea floor, scaled by [Tectonic influence](#height.tectonicInfluence). Trenches form on the sinking side: the ocean's where it meets a continent, and the denser plate's where two oceanic plates meet. They are deepest where the plates close fastest. A trench starts at the foot of the shelf: it reaches full depth half a [Shelf width](#height.shelfWidth) out from the shore, so one right against a coast is shallower. Because it adds to the basin floor, the deepest trenches go below [Max depth](#height.maxDepth).

### intraplate.olderPlateCount

How many plates the earlier cycle had. Where they collided, worn-down old ranges cross today's continents, at the sutures between them. They are grown anew from the regions, with their own random seeds and with no regard for coasts, so their boundaries run anywhere, whatever [Coast affinity](#plates.coastAffinity) says. More older plates mean more sutures and so more old ranges. Like [Plates](#plates.plateCount), a new world starts with a count that suits its size. At 1 there are no sutures, and so no old ranges.

### intraplate.sutureWidth

How far old ranges spread either side of a suture, in region spacings. An old range is broad: it keeps more than half its height half a width out from the suture. Narrow values give thin ridges tracing the seams; wide values give rolling uplands that can merge where sutures run close. It is the counterpart of [Belt width](#tectonics.beltWidth) for the active boundaries.

### height.ancientRelief

Height of the worn-down old ranges along the sutures, where the plates of an earlier cycle collided, like the Appalachians or the Urals. Their crests are rounded, drawn from the rolling noise rather than the ridged one, and they only ever stand on land. Most of a suture's length is gaps between separate ranges, and near an active belt the old range gives way to the new one. It is scaled by [Tectonic influence](#height.tectonicInfluence) like the ranges, but does not follow [Max elevation](#height.maxElevation); 0 for none.
