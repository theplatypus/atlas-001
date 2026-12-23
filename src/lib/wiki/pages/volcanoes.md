# Volcanoes & islands

## In the real world

Most volcanoes stand along the edges of tectonic plates, but some rise in the middle of one, far from any boundary. In 1963 J. Tuzo Wilson proposed that the Hawaiian Islands formed as the Pacific plate moved over a fixed source of heat deep below it ([USGS: Hotspots](https://pubs.usgs.gov/gip/dynamic/hotspots.html)). In 1971 W. Jason Morgan suggested that such sources are [mantle plumes](https://en.wikipedia.org/wiki/Mantle_plume), columns of hot rock rising from deep in the mantle ([Morgan 1971](https://doi.org/10.1038/230042a0)). A volcano grows over the plume, the plate carries it away and cuts it off from its supply, and a new one grows in its place. The result is a chain of volcanoes ordered by age, active at one end and extinct along the rest ([Hotspot](https://en.wikipedia.org/wiki/Hotspot_%28geology%29)).

The [Hawaiian–Emperor seamount chain](https://en.wikipedia.org/wiki/Hawaiian%E2%80%93Emperor_seamount_chain) is the classic example. The active volcanoes are on the Big Island at its south-eastern end; the islands get older to the north-west, then give way to seamounts, and the chain turns north into the Emperor Seamounts, the oldest of which is dated at 81 million years. A bend in the chain marks a change in the Pacific plate's motion about 47 million years ago. A hotspot track is a record of how its plate has moved. Hotspot volcanoes can be enormous: measured from its base on the sea floor, [Mauna Kea](https://en.wikipedia.org/wiki/Mauna_Kea) is taller than Everest is above sea level.

Older volcanoes in a chain are lower, for two reasons. The plate around a hotspot is lifted on a broad swell, and as it moves away and cools it sinks: the depth of the sea floor grows roughly with the square root of its age ([Mid-ocean ridge](https://en.wikipedia.org/wiki/Mid-ocean_ridge)). Meanwhile rain and waves wear the volcano down. Many extinct volcanoes end up as [seamounts](https://en.wikipedia.org/wiki/Seamount) that never reach the surface again, and some as [guyots](https://en.wikipedia.org/wiki/Guyot), seamounts with flat tops planed off by waves when they were islands, now deep under water. In warm seas, a coral reef growing around a sinking island can keep pace with it, turning from a fringing reef into a barrier reef and finally an [atoll](https://en.wikipedia.org/wiki/Atoll), as Charles Darwin first proposed.

![A plate moving over a fixed mantle plume carries a chain of volcanoes away from it, each older one lower, from an active volcano to islands, seamounts and a guyot](img/hotspot-track.svg 'A hotspot track: the plate moves, the plume stays, and the volcanoes it leaves behind sink as they age.')

A second kind of volcanic island forms where plates meet. When two oceanic plates converge, the denser one sinks beneath the other into a trench. Water driven out of the sinking slab lowers the melting point of the mantle above it, and magma rises where the slab reaches a depth of about 120 km, building a line of volcanoes on the plate that stays on top, some distance behind the trench ([Volcanic arc](https://en.wikipedia.org/wiki/Volcanic_arc)). Out at sea, those volcanoes form a curved chain of islands, an [island arc](https://en.wikipedia.org/wiki/Island_arc), like the [Mariana Islands](https://en.wikipedia.org/wiki/Mariana_Islands) or the Aleutians. Where an ocean sinks under a continent, the same process builds a continental arc instead, like the Andes or the Cascades.

Not every island is volcanic. Continental islands such as Britain or Tasmania are pieces of a continent cut off by a strait (see [Land & sea](#topic:land)). And when the sea rises over hilly coastal land, the hilltops and ridges become islands and the valleys between them become inlets: drowned river valleys called [rias](https://en.wikipedia.org/wiki/Ria), or, where ridges run along the coast, the long offshore islands of a Dalmatian coast on the Adriatic ([Concordant coastline](https://en.wikipedia.org/wiki/Concordant_coastline)).

### Further reading

- [Hawaiian Volcano Observatory](https://www.usgs.gov/observatories/hvo), USGS: the volcanoes at the active end of the Hawaiian chain.
- [Subduction](https://en.wikipedia.org/wiki/Subduction), what happens to a plate that sinks, and the volcanoes it feeds.
- [Island](https://en.wikipedia.org/wiki/Island), the kinds of islands and how each forms.

## How the generator does it

Islands come from four sources: continental islands cut by the land mask, and hotspot volcanoes, arc volcanoes and drowned coastal relief raised by the elevation. Hotspot and arc volcanoes need the plates described under [Plates & mountains](#topic:plates). Five stages take part, in this order:

1. **Land mask** cuts continental islands off the ends of landmasses, before any height exists (see [Land & sea](#topic:land) for how the land is planned).
2. **Tectonics** finds where two sea regions on different plates converge. Behind each such boundary, on the less dense plate, the one that does not sink, it places arc volcanoes along a line set back from the boundary, spaced well apart at random gaps and each as tall as the boundary closes hard, with some scatter.
3. **Hotspots** places the hotspots, from the seed alone, spread over the world and kept apart. Nothing the plates do moves them, and you can drag, add or remove them by hand.
4. **Intra-plate relief** traces each hotspot's track. Every plate turns about a pole; turning the hotspot's position about its plate's pole, back through the track age, gives where the plate has carried what formed over it. The track stops where it leaves the plate. The stage raises a broad swell and an active volcano at the hotspot, and older volcanoes at random gaps along the track, each lower the older it is, with some scatter.
5. **Elevation** turns those shapes into metres. On land, a volcano is laid on top of the terrain. At sea, it stands on the sea floor; with volcanic islands on, it breaks the surface where it is taller than the water is deep. Near every coast, the hills of the terrain continued under the sea can rise as coastal islands, which are then cut off from the mainland by a channel. Islands smaller than two cells are left as shoals just below the surface.

Every island cell records which of hotspot, arc and coastal relief raised it most. An island the elevation raises is land for every stage after it, but it does not change the land mask or turn its region into land.

**Shortcuts.**

- Hotspots are perfectly fixed and plates turn at a constant rate, so every track is a single smooth arc. Real hotspots drift a little, and plates change course: the Hawaiian–Emperor bend has no equivalent here.
- Older volcanoes are lowered by a fixed rule, by a share of their height that grows with the square root of their age along the track. The plate does not cool and sink, and nothing erodes them, grows reefs on them or planes them into guyots.
- Volcanoes are smooth cones. Where two overlap, the taller one wins; they do not pile up into a shield.
- Arc volcanoes form only where two oceanic plates meet. Where an ocean sinks under a continent, the generator raises a mountain range inland, with no separate volcanoes.
- Which crust is oceanic comes from the land mask: a sea region is ocean, a land region continent.
- Coastal islands are the peaks of noise continued under the sea, not a landscape of valleys drowned by a rising sea, so there are no rias.

## Parameters

### hotspots.count

How many hotspots lie beneath the plates. Each raises a volcano on a broad swell and leaves a track of older, lower ones as its plate moves on; at sea they are seamounts, or islands where [Volcanic islands](#height.hotspotIslands) lets them rise. They are drawn evenly over the surface and kept apart, under land and sea alike, and placed from the seed alone, so changing the plates does not move them. You can drag them, add one with shift-click or remove one with the hotspot handles, and those edits survive a change of count. How high they stand is [Hotspot relief](#height.hotspotRelief) and how long their tracks are is [Track age](#intraplate.trackAge).

### height.hotspotRelief

The height of the volcano a hotspot raises: on land, how far it stands above the surrounding terrain; at sea, how far it rises above the sea floor. It sits on a swell about a third as high and much wider, and the older volcanoes along the track are lower in proportion. Like the mountain ranges, it is scaled by [Tectonic influence](#height.tectonicInfluence), reaching full height from an influence of one half up, and there are no hotspot volcanoes at all at 0. It does not depend on [Max elevation](#height.maxElevation), so raising the highest peaks does not raise the volcanoes, though nothing climbs above that limit. Whether a volcano at sea becomes an island depends on this against the [Max depth](#height.maxDepth) of the sea around it.

### height.hotspotIslands

Lets hotspot and arc volcanoes at sea rise above the surface. The sea floor is laid first, held under the sea as always, and the volcano is set on it: where its cone is taller than the water is deep, it breaks the surface. That happens over shallow basins, on the ridges that shallow the sea, and at the young end of a chain, where volcanoes are tallest; older or deeper ones stay seamounts. Off, the volcanoes still shallow the sea, but none of them ever breaks the surface. [Coastal islands](#height.coastalIslands) do not depend on this switch.

### height.arcVolcanoes

The height of the volcanoes raised behind a trench where two oceanic plates converge, on the plate that does not sink. Each is a share of this height, larger where the plates close faster, with some scatter, and they stand well apart so that an arc breaks the surface as a broken chain of islands rather than one long ridge. With [Volcanic islands](#height.hotspotIslands) on, those taller than the water is deep rise into islands; off, they are a line of seamounts. It is scaled by [Tectonic influence](#height.tectonicInfluence) as the ranges are; 0 for none. Where the arc stands depends on the plates, and its distance from the trench on the [Belt width](#tectonics.beltWidth).

### height.coastalIslands

How much of the relief drowned off a coast rises into islands. The generator continues the hills of the terrain under the sea, over the inner half of the [Shelf width](#height.shelfWidth), and lets their highest peaks emerge; each is then cut off from the mainland by a channel. At 0 there are none. Higher values let lower peaks through, for more and larger islands. Rough provinces and active mountain belts break up into archipelagos, while calm coastal plains keep few. How tall they can stand follows the [Upland relief](#height.baseRelief), and [Relief variation](#height.reliefVariation) decides how much fine detail their outlines keep off calm coasts.

### landMask.continentalIslands

The share of the ends of landmasses that are cut off from the mainland by a strait, like Britain or Tasmania. A candidate is a group of one to three land regions on the coast, joined to the rest of its landmass by a short neck. A landmass of three regions or fewer keeps its ends, and a cut never splits what remains or leaves less of it than it takes. Each candidate draws its own number from the seed, so raising the share only adds islands, and the same seed always cuts the same ones. The regions cut off stay land. There are none at 0, and none when [Region influence](#landMask.regionInfluence) is 0, since the regions then shape nothing. Their size follows the size of the regions, set by the [Control point count](#controlPoints.count).

### intraplate.trackAge

How far back the hotspot tracks reach, in millions of years. A plate moving at 5 cm a year carries a volcano 50 km in a million years, so fast plates and old tracks make long chains. A track ends early where it reaches the edge of its plate or of the world, and at 0 each hotspot has only its active volcano. The lowering of older volcanoes is measured against the whole track age, so on a track that runs its full length the oldest volcano ends at about a quarter of the active one's height, less some scatter, whatever the age: a longer track spreads the same descent over more volcanoes. Editing a plate's motion under [Plates & mountains](#topic:plates) bends the tracks on it.

### landMask.straitWidth

How wide the strait between a [continental island](#landMask.continentalIslands) and its mainland is, in world units (degrees), so it does not change with the [Grid resolution](#height.resolution). It is never narrower than two cells. Narrow straits give islands that nearly touch their mainland, like Britain at the Strait of Dover; wide ones set them well out to sea. Whatever the width, no land bridge survives: the stage closes any that the noise or coast detail would make, and a region later made land by hand narrows the strait but never closes it.

### height.islandsOffEdges

Keeps the edge of a bounded world from cutting islands in two. Within about half a region of the frame, the relief that raises [volcanic](#height.hotspotIslands) and [coastal](#height.coastalIslands) islands sinks towards the edge, so an island there is smaller, with a round shore of its own, or stays under the sea. Islands farther in are unchanged. It only acts with [Closed edges](#landMask.closedEdges) on, which does the same for continents, and has no effect on a planet, which has no edge. Off, a volcano on the edge is cut by it. A world saved before this switch existed opens with it off, so its islands stay as they were; turn it on to clear its edges.
