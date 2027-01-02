# atlas-001

Interactive, graph-first procedural world generator.

Milestone A - interactive graph geography: control points, Voronoi regions,
region adjacency graph, dual map/graph inspection, pipeline invalidation and
world serialization.

Milestone B - procedural physical world: land/ocean classification, elevation
field, elevation raster rendering with hillshade, and off-thread field
generation in a Web Worker.

Milestone D - ecological world: temperature and moisture fields, biome
classification per cell and per region, and selectable climate layers.

Vector map - the land and water as polygons, the shoreline, contour lines and
biomes, all traced from the fields by marching squares and drawn as sharp
shapes, with the raster reduced to shading over them. Derived artifacts: the fields stay canonical. Contour lines are not
even that: they are a way of looking at the terrain, traced from the height
field by the map when they are shown, at the interval the layers menu sets - on land and at sea alike -
and never stored in the world. The coast is traced from the
continuous field the land mask thresholds, with its sign held to the elevation,
so it falls between cells and agrees cell for cell with the land: the ground
above 0 m, islands included; land and water are traced from the same values and
tile the map exactly. Biomes are smoothed scores traced where neighbours tie, so
they meet without gaps. Region borders are curves shared exactly by both cells.
Stored coordinates are simplified and rounded to about a metre, which took a
planet's geometry from 29 MB to 10 MB.

Close zoom - past the zoom where a stored cell spans 8 screen pixels, the map
keeps finding detail instead of stretching the stored fields: the coast grows
finer bays and headlands, the relief finer ridges and the region borders finer
wiggles, one level of detail per zoom level down to zoom 18. Nothing more is
stored: the detail is a pure function of the world as saved - its seed and
fields - computed when looked at (`src/lib/world/detail`), so the same world
shows the same detail everywhere and export is unchanged. Each level samples
the stored fields bicubically and continues the noise that made them with finer
octaves; elevation always agrees with the detailed coast (land is above sea
level, sea below), and both neighbours of a border share its detail exactly.
On plains each finer octave of relief weighs less than half the one before, so
the slope it adds shrinks and the shading settles as one zooms in, rather than
turning to grain; on rough ground the broad octaves lean towards rounded
ridges. Mountains are not noise: inside the relief skeleton's domain (see
`skeleton` under Pipeline) the detail moves from the stored elevation to the
skeleton's own elevation function by the third level, so the ridges, valleys,
spurs and gullies seen up close are the ones the stored world was averaged
from, and valley floors stay where it puts them. Once the stored valleys lie
about 40 pixels apart, finer tributaries grow from their walls, and each
further generation from the walls of the one before once the valleys so far
lie 40 pixels apart, until they would lie closer than 0.4 km - four to six
generations, each joining its parent at the parent's bed and stopping short of
the ridge above, the deeper ones grown only around the ground being drawn -
and from about 150 m a pixel a finishing erosion
runs as the mountain-lab experiment does: nine passes of drainage and
stream-power wear with the valley floors held fixed, in overlapping blocks
cross-faded where they meet. None of it is stored, and each addition fades in
over about two levels instead of popping in. Water is
detailed with the land: rivers are smoothed through their stored points and
gain finer meanders, except down the skeleton's valleys, where they keep to the
channel; lake shores grow finer bays; sea ice stops at the detailed coast. A
river ends exactly on the shore drawn, of the sea or of a lake, and the ground
beside a lake is always above its water. Rivers carve their valleys: along
every detailed river line the ground is lowered into a valley that is wider and
deeper the higher the river's stream order - V-shaped for streams, flat-floored
for big rivers - with the fine relief calmed on its floor and a narrow channel
under the river itself, never cutting away more than 70% of the ground's
height. Ground filled with sediment stays smooth at every zoom, at the level it
was filled to, and only rivers and lakes cut into it. The relief map keeps its elevation colours below 1,200 m;
above, ground turns to bare rock where the warmest month is too cool for trees,
and snow lies where the warmest month stays below freezing at the detailed
height - the climate's summer temperature corrected by its lapse rate, or a
latitude snowline before the climate has run - except on faces steeper than
about 35 degrees, which stay rock. It is shaded as a cartographer would: slope
in metres, heights exaggerated less the closer one looks (never more than 20
times), light from four directions around the north-west so slopes facing away
stay readable, and flat ground keeping its exact unshaded colour.
A Web Worker builds map tiles from it through a `wb://` protocol: vector tiles
for the coast, contour lines and regions, and relief tiles that carry their
colours and shading. Both sample on a lattice of the zoom level rather than of
the tile, so tiles meet without a seam; tile URLs carry a version of the world,
so an edit never shows an older tile. The relief map is drawn from relief tiles
at every zoom. The place details and region selection read the detail of the
current zoom, so they describe what is drawn: a pin in a bay that only shows
up close reports sea there, and land again once zoomed out.

Opening the editor offers a world straight away: "Generate a world" picks a
random, readable seed (`cobalt-fjord-42`) at the chosen size; both show in the
World panel so the same world can be made again, and the dice beside the
seed makes another.

Editing - the layers menu's Handles row picks what can be dragged, one kind at
a time so handles never sit on top of each other: region control points to
reshape regions, river nodes to bend the rivers that meet them, the tips of
plate motion arrows (or type a speed and heading in a plate's inspector) to
change how plates move, or hotspots - drag one to move it, shift-click to add
one, and remove one from its inspector, which also says whether it rises into
an island or stays a seamount - or the relief skeleton ("Skeleton"): drag a
ridge or valley anchor and the terrain and rivers follow it; dragging a
confluence moves every tributary mouth on it, and a valley's inspector removes
it with everything upstream, leaving high ground where it ran. All are
replayable edits that survive regeneration; a hotspot edit redoes its track
and relief, never the plates, and a skeleton edit naming an anchor that a
regenerated skeleton no longer has does nothing.
Click something selected to let it go, or press Escape. Right-click drops a pin
with everything the world knows about that place; drag the pin and the details
follow it, and close them (or press Escape) to remove it. The ruler beside the zoom buttons
measures: click two points for the great-circle distance between them, drawn
as the arc it follows; Escape puts it away.

What the map shows is chosen from a layers menu on the map itself, in the order
a map is read: the map (relief, biomes, a climate field, tectonic uplift or
blank), then what the regions add over it (a tint - land and sea, plates or
debug colours - and their borders), then what is drawn on top (coast, rivers,
lakes, contours with their interval, style and "Contour heights", plate boundaries, hotspots and sutures, sea ice), then which handles can be dragged,
then the display (flat or globe, 3D relief). A click on the
map closes the menu. The preferences button beside it holds what belongs to
the user rather than to the world: the language, and one Detail control for how
finely every vector feature is drawn. Both are kept in the browser; the detail
is that of the worlds generated from then on, and an opened file keeps its own.
3D relief raises the map by its detailed elevation, on the
flat map or the globe, with every map and overlay draped over it: the sea lies
flat at sea level and each lake flat at its water level. The light stands at
the top-left of the screen however the map is turned, on every map and on
illuminated contours, which catch up once a turn ends. Turning it on tilts the
camera and lets the map be tilted and turned (right-drag, touch, or the compass
beside the zoom buttons); turning it off returns to straight above, north up,
and the map stays that way. Heights are stretched by the zoom alone, with
nothing to set: 10× from afar (to about zoom 6), where true heights would look
flat, halving every 1.8 zoom levels down to true scale at zoom 12, without
rebuilding any tile. It holds still while the camera moves, so zooming a
tilted map runs smoothly, and eases to the new zoom's value in under half a
second once the camera stops, the view left where it is. Like flat or globe, it is a display choice that
neither a new world nor a pipeline stage changes. Contours are
plain or illuminated: illuminated (Tanaka) contours are light where their slope
faces the light, dark where it turns away, and wider the more it does, which
models the relief with lines alone. At close zoom contours are traced from the
relief two levels of detail coarser, as any contour map generalises its lines,
still on the detailed coast and never across a lake; switching style only
repaints them. "Contour heights", on by default, labels every index contour
(every fourth line) with
its height in metres - depths at sea as positive numbers, in blue - along the
whole line, upright and never overlapping, at any zoom, on the globe and in 3D;
turning it off only hides the labels.
The default view - what "Generate new world" returns to - is the map itself,
with contour lines and no region borders or handles. Opening a stage in the
pipeline switches the view to what that stage is about: the regions with their
control points, the land and sea, the plates with their motion arrows, the
uplift field, the climate, the rivers with their nodes, the biomes (see
`src/lib/editor/views.ts`); closing it goes back to the view from before. Otherwise, turn on "Borders and selection" to work with regions (a region tint shows
without it; it adds the borders, hover and selection), and pick a
kind of handle to edit. Region borders, when shown, stay on over every map,
fading as it zooms out; hovering a region outlines it, and clicking selects it. Sea ice is drawn over any map, not
only the biomes.

Where biome borders run is a parameter of the biome stage, not of the view:
cell by cell (the default) follows the climate wherever it goes; "follow
regions" gives all the land of a region the biome most of it is, written into
the biome field itself, and the map then paints each region polygon with it,
the coast still cutting it. Sea ice follows the cold either way.
Region borders are curved and, by "border noise", wiggled - the wiggle is a
function of the border alone, so neighbours still share it exactly and no
border can cross another.

Worlds can be a bounded region or a whole planet, poles included, and
can be viewed as a flat map or on a globe.

Milestone C - hydrological world: depression filling, D8 flow routing and
accumulation, a validated river DAG with Strahler stream order, river rendering,
and a graph inspector that switches between the region graph and the river
network. A water balance between the climate and the rivers gives them
variety: runoff from rain and heat, channels drying up across dry country
(drawn dashed where they lose water), freshwater lakes, saline lakes with no
outlet and salt flats in the basins, and deltas where big rivers reach the sea
over flat ground.

```bash
npm install
npm run dev        # editor on http://localhost:5173
npm test           # unit tests (vitest)
npm run test:e2e   # end-to-end tests (playwright)
npm run check      # svelte-check, TypeScript strict
npm run lint       # eslint + prettier
npm run budget     # generation time against its budgets, on a quiet machine
npm run calibrate  # the relief skeleton measured against real ranges
```

On every push, GitHub runs the type check, lint, the unit tests and the build,
and publishes `main` to https://theplatypus.github.io/atlas-001/ when they pass.
The end-to-end tests and the budgets run only on your own machine.

## Layout

```
src/lib/world/          canonical world model - no UI, no MapLibre, no Svelte
  model/                ids, extents, metadata, edits, undo, world factory
  graph/                GraphStore (graphology), river DAG validation
  geometry/             GeometryStore - polygons/lines/points by id, and the
                        Voronoi diagram on the sphere
  fields/               FieldStore + ScalarField - continuous data (TypedArrays)
                        and the grids they lie on, a raster or a planet's
                        cube-sphere: where cells are, their size, area and
                        neighbours, and how a place is read
  pipeline/             steps, patches, runner, invalidation, provenance
  generation/           deterministic RNG, noise, sampling, generation steps
    height/             the height kernel and its worker boundary
    flow/               the flow-routing kernel and its worker boundary
    rivers/             joining river lines where they meet, splitting them into
                        reaches, delta branches
    climate/            the climate kernel, and its way to a planet's grid and back
    vector/             marching squares: field -> polygons and contour lines
  skeleton/             the relief skeleton: valley tree, ridges, their elevation
    lab/                the exact port of the mountain-lab experiment
  detail/               close-zoom detail: a pure function of a world snapshot
  parallel/             a row pool that splits per-cell kernels across threads
  serialization/        WorldSerializer: the .world file, and the older JSON

src/lib/rendering/      export adapters (world -> GeoJSON, field -> raster)
  tiles/                close-zoom vector and relief tiles, built in a worker
  poles/                the globe beyond 85.05 degrees, which no tile reaches
  export/               the map as an image, the terrain as a 16-bit heightmap
src/lib/editor/         Svelte stores and components
src/lib/i18n/           every text and number shown, in English and French
src/routes/lab/         dev page rendering the mountain-lab reference patch
static/glyphs/          the map's font glyphs (see below)
scripts/                build-glyphs.mjs, which makes them; bench, hashes and
                        profile (generation time, stage output hashes, CPU
                        profiles per stage), calibrate (real-range bands),
                        calibrate-relief (the lab), planet-stats (what the bench
                        planets hold), screenshots
```

The map draws text only from signed distance field glyphs, served by the app
itself so it never asks another origin for fonts. `static/glyphs/Noto Sans
Regular/0-255.pbf` holds the Latin-1 range of Noto Sans Regular (© The Noto
Project Authors, SIL Open Font License 1.1, in `OFL.txt` beside it). To rebuild
it, download the font from the URL in `scripts/build-glyphs.mjs` and run
`node scripts/build-glyphs.mjs <NotoSans-Regular.ttf>`: the script checks the
font's SHA-256, renders the glyphs in Playwright's Chromium with TinySDF and
MapLibre's glyph settings, and writes the same file byte for byte.

## Detail scales with the world

Everything that decides how much detail a world has used to be an absolute
number - 256 cells, 180 control points, 0.05% of the grid for a river - so a
world covering twenty-five times the area got the same budget spread twenty-five
times thinner. Cells went from 0.23 degrees across on a region to 1.4 on a
planet, and there were 2.6 regions per thousand square degrees instead of 75.

Those quantities are now densities, and the defaults for any world size are
derived from them:

- Grid resolution counts cells along the _longer_ axis, and the other follows
  the world's aspect ratio. A square grid over a 360x170 world spent as many
  rows on 170 degrees of latitude as columns on 360 of longitude.
- The default resolution and control point count are computed from the extent so
  cell size and region density stay constant. Both are capped so a planet cannot
  silently ask for a gigapixel field.
- Rivers start from a catchment measured in square degrees rather than a share
  of the grid, which makes river density independent of both world size and
  resolution.
- Continent size grows with the world, sub-linearly. This one is not a density -
  a continent is a continent whatever window you view it through - but the
  region default of 22 degrees turns a planet into a sponge of sixteen small
  landmasses.
- Octaves are clamped to what the grid can represent. An octave whose features
  are finer than two cells cannot be sampled, so it contributed aliasing rather
  than detail while still costing a noise evaluation per cell. The pipeline
  panel reports when octaves were dropped.

Constant detail density means a planet genuinely has tens of thousands of
streams where a region has hundreds, so rivers are drawn by stream order: at
world zoom only the major systems, dropping to every headwater as you zoom in.
The data always holds all of it - this is purely what the map chooses to show.

## Regions and planets

World coordinates are geographic: x is longitude, y is latitude. Whether a world
wraps is derived from its extent rather than stored - a world spanning the full
360 degrees is a planet, anything narrower is a region with real edges - so
there is no second source of truth and no format change.

Everything that measures or walks the surface accounts for this:

- **Noise** is sampled on an actual sphere in 3D for a planet, on a sphere of
  radius 180/pi so one unit of arc is one degree and `noiseScale` means the same
  thing in both worlds. A seam at the antimeridian and the smearing of features
  into spokes at the poles are both artifacts of treating lon/lat as a plane;
  neither can happen on a sphere, because a sphere has no edge.
- **Voronoi cells** are built on the sphere: borders lie halfway between two
  points along the surface, so the antimeridian and the poles are places like
  any other, and a cell's elevation and climate are read from the ground nearest
  to its point.
- **Control points** are placed by a Poisson-disc sampler that measures along
  the surface, which spreads them evenly over it. Worlds saved before it keep
  the dart throwing they were made with (the "Point sampler" parameter), so
  their points and the edits on them stay put when they regenerate.
- **Fields** (land mask, elevation, flow, climate) lie on a cube-sphere: the six
  faces of a cube blown up to a sphere, each a square of cells. The largest cell
  covers 1.41 times the ground of the smallest, and every cell has eight
  neighbours but the three round each of the eight corners, which have seven. A
  face's edge, the antimeridian and the poles are ground like any other: water,
  blurs and coasts cross them. A bounded world keeps a raster of longitudes and
  latitudes, whose cell width is computed per row. Every stage reads either
  through the same interface (`src/lib/world/fields/grid.ts`), in distances and
  areas on the ground.
- **Close zoom** reads the faces directly, and blends two of them within half a
  cell of their common side.
- **Region area** is reported twice: `area` is the planar polygon area in square
  degrees, a property of the shape; `surfaceArea` is the exact spherical area
  and is the one to use for anything physical.

### What a planet still approximates

- The flat map stops at 85.05 degrees, where Web Mercator does. The globe shows
  the ground beyond, on two caps drawn from the map's own layers
  (`src/lib/rendering/poles/`): without labels, and softer than the map very
  close up.
- The climate walks the wind along parallels, on a raster the fields are
  converted to and back. Within 2 degrees of a pole, where the wind has no
  meaningful east, a row takes its mean.
- The cube has eight corners, where three faces meet and a cell has seven
  neighbours instead of eight. They are always in the same places, at 35
  degrees north and south.

Planets saved when they stopped at 85 degrees are upgraded as they open: see
"World files".

## Architectural invariants

These are enforced by review, by the type system and by tests:

- **No `Math.random()`.** Every stream comes from `RngSource`, namespaced as
  `worldSeed::step[::entityId]`.
- **Rendering is never canonical.** No MapLibre object is stored in the world;
  `src/lib/world` imports neither `maplibre-gl` nor `svelte`.
- **Steps return patches.** A `GenerationStep` receives a `ReadonlyWorld` and
  returns a `WorldPatch`; `applyPatch` is the only mutator.
- **Stable ids.** `cp_g####` for generated control points (reproducible from the
  seed), `cp_m####` for hand-added ones, `rg_*` derived from the source control
  point, `adj_*` for adjacency edges. Nothing is keyed by array position.
  graphology's auto-generated edge keys come from a process-global counter, so
  the region step assigns its own keys.
- **Continuous data is never a graph.** `ScalarField` holds a `Float32Array`.
- **Edits are semantic and replayable.** The pipeline replays the edit log onto
  freshly generated artifacts, so generation code knows nothing about editing.

## Pipeline

```
controlPoints ──► regions ──► landMask ──► plates ──► tectonics ──► hotspots ──► intraplate ──► skeleton ──► height ──┬─► flow ────┬─► water ──► rivers
                                                                                                                     └─► climate ─┴─► biomes
```

`landMask` classifies each region as land or sea and draws the mask from those
decisions, so the regions - and the control points that make them - shape the
continents: fewer points give chunkier land, and dragging one moves the coast.
"Region influence" blends back towards the plain noise coast, and "coast
roughness" bends region borders into headlands and inlets. On a bounded world
the regions along the frame are sea ("closed edges"), so every continent ends
on a coast of its own, one region short of the frame, instead of being cut off
by it; a region there can still be made land by hand. The bent
borders can still carry a headland across those regions, and volcanic and
coastal islands rise later, from the sea floor: both sink towards the frame, so
that it cuts none ("Keep land off edges"; off in worlds saved before it
existed). `plates` groups the
regions into tectonic plates, grown outwards from seed regions across the
adjacency graph, and gives each a rotation about a pole on the sphere.
`tectonics` works out what happens where plates meet: their relative motion and the crust on each side (continental for
land regions, oceanic for sea) decide what forms: collision ranges, coastal
ranges over subduction trenches, island arcs, rift valleys, mid-ocean ridges.
The result is an uplift field and the boundaries, as a graph and as lines by
kind. The two are separate stages so a plate's motion can be edited like
anything else - an edit replayed onto the plates - and only the consequences
recomputed. `hotspots` places the hotspots ("Hotspots", sized to the world),
spread over it from the seed alone; they are a stage of their own so hand
edits - moving, adding, removing - replay onto them before the next stage
reads them. `intraplate` adds the relief that forms away from today's
boundaries. Hotspots sit still beneath the moving plates: each raises a volcano
with a broad swell, and leaves behind it, along the path its plate's rotation
traces back over "Track age" (80 Myr by default), a chain of older volcanoes,
lower the older they are - seamount chains at sea.
Plates of an earlier cycle, grown again from the regions with a salt of their
own, leave worn ranges where they once collided, crossing today's continents,
broken into massifs and fading where an active belt takes over. Both are fields
from 0 to 1, with the hotspots, their tracks and the sutures as lines for the
"Hotspots and sutures" overlay.

`skeleton` builds the mountains' structure before any height is set, as the
mountain-lab experiment (`/lab`, `src/lib/world/skeleton/lab`) does on one
patch. Its domain is the mountainous land: where the uplift field, the old
ranges or the hotspot volcanoes would raise the ground by more than a
threshold, plus a margin. Points are scattered densely there and sparsely
elsewhere ("Point budget" caps them), uplift raises them and stream-power
erosion wears them down until a drainage network and its divides emerge.
Erosion runs more easily along a belt than across it ("Strike alignment"), so
trunk valleys run along the ranges and tributaries cut across them, as in
folded mountains. The result is stored as two graphs: a **valley tree** -
anchors from each mouth upstream, with a bed elevation and the area drained,
tributaries sharing their parent's anchor at the confluence, every trunk ending
at the sea, a lake, the world's edge or the edge of the domain - and **ridge
curves** along the divides, each anchor carrying a crest height above the
valleys beside it. "Erosion" (1 by default) sets how deep the valleys are cut
below the crests; at 0 the mountains are the high ground alone. "Glaciation"
(1 by default) turns the valleys whose ground rises near or above the snowline
(by "Snowline", where a first climate's snowfall and melt balance, or by
latitude alone: about 600 m at the poles, 5,200 m at the equator) into troughs - wider,
flatter floors, walls rising late and steeply - lowering their beds the more
ice ran through them, so basins are left where the glaciers ended. The
highest crests stand at the core of the hardest collisions and reach "max
elevation" there; old ranges and volcanoes rise to their own heights. A
region-size world resolves valleys about 5 km apart; larger worlds are coarser,
and no world stores more than 60,000 anchors.

That first climate is worked out inside the stage, with the climate's own
model and parameters, on cells of about 100 km over the mountains as they stand
before any valley, because the climate stage needs the finished relief. Its
runoff also drives the erosion ("Rain-driven erosion"): wet flanks are cut
deeper than dry ones. So changing a climate parameter regenerates the relief.

From the skeleton, mountain elevation is a function of position, the same on
any thread: each curve passes through its anchors as a Catmull-Rom spline,
bent between them by seeded noise ("Variation"); the high ground rises to the
ridge crests; and each valley lowers it to a bed along its profile, with a
floor that widens with the area drained, two walls shaped independently with
their own spurs and gullies, and a shallow inner channel wandering across the
floor - the lowest valley winning, so the order they are taken in does not
matter. Plains have no skeleton: there, grid routing and noise still decide.

The skeleton's constants are calibrated against real mountain ranges, not
against the lab. `npm run calibrate` generates a region and a continent on
three seeds each, plus a straight test belt, and measures what geomorphology
measures on real ranges: the Hack exponent and bifurcation ratios of the
valley tree, the spacing of a belt's outlets against its width, relief within
5 km, the hypsometric integral, how valley floors widen with the area drained,
slopes at 90 m and how valley density grows from zoom 9 to 14. It prints each
measure with its band and the source of the band, and fails when a median
leaves it; `docs/relief-skeleton/calibration.md` records the sources, the
results before and after the tuning and the constants that came out of it.

`height` turns the mask into an elevation field, with micro-relief -
low rises a few cells across and a few tens of metres high, strongest on plains -
laid over everything, so a coastal plain is rolling ground whose water gathers
into valleys rather than an even ramp drained by parallel streams. Hills,
uplands and plateaus come from noise and stay within "upland relief" (1600 m by
default), whatever the peaks do. Inside the skeleton's domain the stored height
is the skeleton's elevation averaged over each cell, not sampled at its
centre, so a valley narrower than a cell lowers it in proportion to the ground
it covers; it meets the plains around it without a step, and the height stage
does no erosion of its own. It does lay down sediment ("Deposition"): a share
of the rock cut from the mountains travels down the drainage and settles where
the slope eases, in fans at the mountain front, in closed hollows, and in lobes
of new land off river mouths. The `sediment` field holds the thickness, and
`deltaLand` the lobes. "Tectonic influence" sets how much the plates
decide; at 0 there is no skeleton and no mountains, only uplands. Mountains
come from the plates alone, so raising "max elevation" makes the ranges taller
without lifting the plains, and the intra-plate fields bring their own
heights, "Hotspot relief" (3000 m) and "Ancient ranges" (1500 m), also scaled
by tectonic influence: they only raise the ground and never move the coast of
the land mask. At sea, with
"Volcanic islands" on (the default), a volcano set on the sea floor breaks the
surface where its cone is taller than the water is deep: over shallow basins
and at the young end of a chain the volcanoes become islands, the older and
deeper ones stay seamounts, and islands under two cells stay shoals just below
the surface. Off, every seamount stays under the sea. Every stage after `height` reads land from the elevation alone: land is the
ground above 0 m, so the islands are land like any other. The coast draws their
shores, water drains them to their own shores, and climate, biomes and
close-zoom detail cover them; the regions and the land mask stay as they were,
the islands lying in sea regions. The land mask is the plan the height follows,
on the height's own grid ("Resolution" in the elevation stage), and the height
keeps every cell of it at least a metre above the sea. The islands output only
records where each island came from. Worlds saved before intra-plate
relief or volcanic islands existed load with them at 0 (or off) and regenerate
as they were made, a hotspot count saved with the intra-plate stage moving to
the hotspots stage; erosion and glaciation values saved with the height stage
move to the skeleton stage. It also computes per-region elevation statistics,
from the stored ground;
`flow` fills depressions and routes water over the bare ground, with the
skeleton's valleys burned into the routing surface first - the bed
interpolated along each valley, never rising downstream - so mountain water
drains down them; the stored height is left as it is. Steepest
descent alone sends every cell of an even slope the same way, so plains drained
in combs of parallel streams that never met; each slope is jittered a little
(by "wander") so near-equal ways down are taken at random, and paths that step
into the same cell merge into branching networks. On open ground where less than
the "Channel area" has gathered, "Diffuse flow" spreads water over every lower
neighbour, widely on gentle slopes; channels, filled hollows and the skeleton's
valleys send all of theirs one way. `water` lets the
climate have its say, and `rivers` extracts the network. They are separate
stages on purpose, so retuning what counts as a river does not redo the
expensive fill and accumulation, nor the water balance.

`water` walks the flow directions upstream first. Each cell sheds its runoff
(Pike's form of the Budyko curve: most of the rain where it is wet, almost none
where it is dry); a channel crossing dry ground loses water at a rate set by
its width, so the square root of its flow falls steadily and a great river
crosses a desert that swallows a small one. Each basin flow routing filled
keeps a lake, which spreads from its lowest cell, always on to the lowest cell
beside the water, until its surface evaporates what reaches it. So a lake is
one body of water, and where ground above the water parts it into pools, each
pool of at least three cells is a lake of its own. If it fills to the rim it overflows as a freshwater lake, and the
overflow cuts the rim - deeper for more water, the stream power law - so the
lake sits below the cut; a basin shallower than the cut drains away. If it
evaporates everything first it is a saline lake with no outlet, and if almost
nothing reaches it, a salt flat. A hollow shallower than 8 m keeps no lake: the
dips between the rises of a plain hold streams, not ponds. With "climate influence" at 0 this is plain
flow accumulation, every basin overflows and every river reaches the sea.

`rivers` thresholds that discharge rather than the bare catchment. A river ends
at a mouth - on the sea coast as drawn, at the edge of the world, or in a lake

- or at a sink where dry ground has taken its water; a lake's outflow starts
  inside the lake. Reaches that end with much less water than they carried are
  marked intermittent. A river big enough at the sea (by "delta catchment"),
  reaching it over low ground, splits a few cells inland into a delta: its own
  channel plus up to three branches that peel off it, clear of other rivers,
  on the way to the coast.

Each artifact carries a state: `missing`, `valid`, `dirty`, `computing`,
`error`, `overridden`. Moving a control point leaves `controlPoints` valid and
marks `regions` dirty; nothing recomputes until the user asks (or enables live
update). Every run records provenance: duration, parameter hash, input and
output hashes, entity counts.

## Editor interactions

- "Generate new world" discards the current world and runs the whole pipeline on
  the seed in the box. It always rebuilds, so it doubles as a reset.
- "Auto-regenerate after edits" (on by default) re-runs the stale stages when an
  edit lands - on drag end, never mid-drag. Turn it off to work with explicit
  regeneration: edits then only mark downstream stages dirty, and the map dims
  the region fills, dashes their borders and shows a banner saying the polygons
  no longer match the control points.
- "Size" picks a bounded region, a larger continent, a whole planet, or a
  custom footprint: width and height in degrees and a centre latitude and
  longitude, starting from the size selected before. A custom world is always a
  bounded region - 5 to 359 degrees wide, 5 to 170 tall, within ±180 by ±85
  degrees - and a centre that would cross a limit is moved, the footprint
  actually used shown beneath. The welcome card and the World panel share the
  choice, and an imported world shows its own size.
- "Grid" is the number of cells along the longer side of the next world: 256 for
  a region, 512 for a continent and 1536 for a planet, unless − or + is pressed.
  It is set in the World panel only; the welcome card uses it without showing it.
  The same seed, size and grid give the same world everywhere. Where memory is
  short, a planet starts from 768 cells instead, and a note says so: on a device
  that reports 2 GB or less, on a phone or tablet with at most two cores, and
  after the browser closed the page over a finer world. The value follows the
  world on the map.
- "Shape"
  switches between the flat map and a globe; on a globe only the hemisphere
  facing you can be clicked, which is what you would expect. A planet is framed
  from far enough away to be seen whole rather than fitted to its bounds, which
  would put the camera on its surface.
- Both side panels collapse with the handles at the edges of the map, and start
  collapsed when the window is too narrow for three columns.
- "Field" switches the raster between elevation, temperature, moisture and
  biomes; every layer is shaded by the terrain relief, so a climate map still
  reads as geography. The relief map comes from relief tiles, coloured and
  shaded in the tile worker; "Shade the relief" asks for shaded or unshaded
  tiles. "Regions" can colour the polygons by biome, using the same
  palette as the raster.
- Click a region or a control point to select it - at close zoom, the region
  whose detailed border holds the click; the graph inspector shows the
  node, its attributes and its adjacent nodes. Clicking a neighbour in the
  inspector re-selects it on the map, so selection is bidirectional.
- Drag a control point to move it (regeneration happens on drag end). The drag
  is tracked on the window, so releasing the button over a side panel still ends
  it. A point dropped outside the world is clamped just inside the extent, never
  exactly onto the border - a generator sitting on the border would produce a
  cell whose own generator lies on its boundary.
- Shift-click the map to add a control point - or, with hotspot handles shown,
  a hotspot.
- "Remove point" in the inspector deletes one.
- Undo with Ctrl+Z, or Cmd+Z on a Mac, and redo with Shift and the same, or
  Ctrl+Y; the two buttons on the map do so too, and name what they would undo or
  redo. Every edit and every parameter can be undone, back to the world as it was
  generated, imported or opened, and what one action changed together, such as
  resetting a topic, is undone together. An undone edit leaves the edit log: its
  stage runs again with the edits left, and the stages after it follow
  "Auto-regenerate after edits". Asked for during a run, it waits for the run to
  end. In a text or number field the shortcuts are the browser's.
- Export/Import round-trips the whole world, including the edit log (see
  [World files](#world-files)).
- The world is saved in the browser a second after each run or edit, and the
  ones it replaces are kept: see [Saved worlds](#saved-worlds).

- "Language" switches between English and French, on the welcome card and in the
  preferences beside the layers menu. The browser remembers it; a world has no language, so its file is
  the same in both. Ids, seeds and the notes a stage writes stay in English.

`window.__atlas001Map` exposes the MapLibre instance for debugging and for
end-to-end tests that need to project world coordinates to pixels;
`window.__atlas001Detail()` the close-zoom detail the map draws, and
`window.__atlas001TileTimings()` how long the worker took over recent tiles.

## Languages

Every text of the interface is in a catalogue: `src/lib/i18n/en.ts`, and
`fr.ts` with `frWorld.ts` for French. The names and summaries of stages,
parameters and biomes are written in English where the world declares them, and
only their French is in a catalogue. English ships with the application; another
language is fetched when it is chosen. The `/lab` page is in English only.

**To add a text**, add a key to `en.ts` and read it from `language.text` in a
component. `npm run check` then fails until `fr.ts` has the key too. A text with
a value in it is a function. In `fr.ts`, type plain spaces before `:` or `?`: the
catalogue makes them no-break ones. The French terms are in
[docs/languages/glossary.md](docs/languages/glossary.md). A new parameter, stage
or biome needs its French in `frWorld.ts`: a unit test fails without it.

**To write a number**, use `numbers` of the catalogue and name the kind of
quantity: `text.numbers.write('elevation', metres)`. It chooses the unit, the
decimals and the separators, and `numbers.read` reads what a user types. A text
never names a unit, and unit tests refuse a number formatted anywhere else.

**To add a language**, for example German:

1. Add its id to `LanguageId` in `numbers.ts`, and what differs there: compass
   letters, spacing, and how a typed comma is read.
2. Write `de.ts` as a `Catalogue`, with the words `Intl` has no unit for.
3. Add it to `LANGUAGES` in `language.svelte.ts`, and to its import.
4. Add it to the tests in `tests/unit/languages.test.ts`.
5. Put translated wiki pages in `src/lib/wiki/pages/de/`, and diagrams with words
   in `src/lib/wiki/img/de/`. A page without one is shown in English, and says so.

**To change a wiki page**, change it in both languages. A unit test fails when an
English page changed and the French one was not looked at since: once it is right,
`npm run wiki:reviewed -- climate` records it.

## Climate

Temperature comes from how much sunlight each latitude receives over a year,
which is not a free choice: it follows from the planet's **axial tilt**. Expanded
in Legendre polynomials, the annual-mean insolation is

```
S(lat) / S_mean = 1 + s2 * P2(sin lat)      s2 = (5/16) * (3 sin^2(tilt) - 2)
```

Earth's 23.44 degrees gives s2 = -0.477, the value quoted in the energy-balance
literature, and an equator-to-pole insolation ratio of 2.37 against an observed
2.4. The shape of that expression is the interesting part:

| tilt | s2     | consequence                                   |
| ---- | ------ | --------------------------------------------- |
| 0    | -0.625 | the steepest gradient a planet can have       |
| 23.4 | -0.477 | Earth                                         |
| 54.7 | 0      | every latitude receives the same annual total |
| 90   | +0.313 | the poles receive _more_ than the equator     |

Each latitude is then placed at its radiative equilibrium - temperature goes as
the fourth root of sunlight - and **heat transport** blends that towards the
global mean: 0 leaves every band in local balance, 1 is a planet circulating so
vigorously it is isothermal. Earth sits near 0.2. **Mean temperature** sets the
overall level, standing in for solar output and greenhouse together, and is held
fixed as the gradient changes so retuning the contrast does not drag the whole
world warmer.

So the three temperature parameters are physical rather than chosen end points,
and the consequences fall out rather than being dialled in: tilt a planet past
54.7 degrees and its poles really do come out warmer than its equator. The stage
reports the sea-level equator and pole temperatures it ended up with, because a
physical parameterisation is only usable if you can see what it produced.

Moisture is **advected rather than measured**. Air enters from upwind carrying
whatever it picked up over water and drops a share of it on every land cell it
crosses, more where the ground climbs. That one rule produces the three things a
distance-to-ocean model cannot: wet windward coasts, dry interiors, and rain
shadows behind mountains. Prevailing winds are banded like the real atmosphere -
trades, westerlies, polar easterlies - so which coast is the wet one depends on
latitude.

With "Conserve moisture" on (the default), the air is walked a second time and
its water is accounted for: the rain on a cell is what the air loses there, the
sea and the lakes add what evaporates from them, and "Moisture recycling" sets
how much of the land's own evaporation goes back into the air. Potential
evaporation is worked out month by month from temperature and day length
(Thornthwaite), or from the mean temperature alone ("Evaporation model"); the
`evaporation` field holds it, and the water stage uses the same one.

Two details matter for correctness:

- Drying is expressed per degree of arc travelled and per kilometre climbed,
  never per cell, so the climate does not change when the resolution does.
- Only climbing _above_ the highest ground the air has already crossed wrings
  out more moisture. Without that, every bump in the terrain dries the air a
  little and a continent's interior ends up at zero rainfall however gentle the
  coefficients are.

Biomes are a deterministic lookup on temperature and rainfall - a Whittaker
diagram. Elevation does not appear in it: the lapse rate has already cooled high
ground, so a mountain becomes tundra and then ice on its own rather than through
a second rule that could disagree with the temperature field. The same lookup
runs per cell for the map and per region from that region's mean climate, so a
region's biome always agrees with the numbers shown beside it.

The default region is centred on 30 degrees north rather than the equator. A
world sitting on the equator can only ever be tropical, whatever the parameters
say.

## Rivers as a graph

Water is the clearest case for the graph-first model. The flow field says where
each cell drains; the river network says what that _means_. Cells carrying
enough upstream area become river cells, and the places where the network
changes shape - headwaters, confluences, outlets, dry ends and delta apexes -
become nodes, with the runs between them as edges carrying length, drop, slope,
discharge and Strahler order.

The result is a directed forest of in-trees rooted at the mouths and sinks, and
it is validated explicitly before it is handed back: directed, acyclic, at most
one outflow per node except at a delta, every path ending at a mouth or a
sink. `validateRiverDag` returns the
failures rather than throwing, and the stage turns them into an artifact error.

Rivers are drawn smoothed along whole stems: reaches are joined through each
confluence along the biggest inflow, the cell staircase is straightened to
within half a cell, rounded, and cut back into reaches where the nodes land on
the curve, so a river does not kink at every confluence. Meanders scale with
the channel - wide loops on big lowland rivers, barely a bend on a brook - and
advance unevenly, so no stream is a regular zigzag. They are measured along the
ground, so they keep their shape near the poles ("Even bends to the poles"; off
in worlds saved before it existed, which regenerate as they were). In the mountains a reach
that runs down a skeleton valley (at least 80% of its cells on the valley's
burned line) takes the valley's inner channel as its line instead, its nodes
snapped onto it, and is not meandered: the river lies on the floor the terrain
carved for it at every zoom.

None of those steps looks at the other rivers, so two lines may cross, or run
on side by side, before the confluence flow routing found. A last pass over
the drawn lines settles it (`generation/rivers/joinStems.ts`): whole rivers are
placed one at a time, the biggest first, and each ends where it first meets one
already there. Reaches therefore touch only at nodes. A confluence that moved
keeps its id, never sits higher than the rivers flowing into it, and carries
the water of every river that joins above it. Rivers sharing their last cell
before the sea or a lake meet at a junction there and reach the shore as one,
and a meander swings at most 0.4 of the way to the next river.

Clicking a river on the map selects its edge and highlights the whole path to
the sea. That question - "where does this water go" - is a walk over the graph,
not a spatial query, which is the point.

## The height boundary

Terrain generation is the first stage expensive enough to matter, so it sits
behind an explicit interface:

```ts
interface HeightGenerator {
	generate(input: HeightInput): Promise<HeightOutput>;
}
```

`HeightInput`/`HeightOutput` carry only numbers, plain structs and TypedArrays.
`computeHeight` is a pure function over them, shared by the inline generator and
the worker; buffers are transferred, never JSON-encoded, and the caller's arrays
are copied before transfer so the world's own field can never be detached. In
the browser the work runs in a Web Worker, in Node (unit tests) it runs inline,
and worker construction failures fall back to inline rather than breaking.

Per-region elevation statistics are computed inside the kernel rather than in a
second pass on the calling thread: at 1024x1024 that keeps 1670 ms of the
1672 ms step off the UI thread. This is the seam a Rust/WASM implementation
would replace.

## World files

Export writes `<world id>.world`: a binary file of format version 2, a quarter
of its JSON or less (about 41 MB for a planet).

```
8 bytes   89 57 42 57 0D 0A 1A 0A   ("\x89WBW\r\n\x1a\n")
u32 LE    format version
u32 LE    header length in bytes
header    gzip(JSON): metadata, parameters, provenance, edits, table of chunks
chunks    gzip(bytes): one per field, one for the graphs, one for the geometries
```

Every value comes back bit for bit, so nothing needs regenerating, and gzip's
checksum tells which chunk of a damaged file is broken. The code is in
`src/lib/world/serialization/`.

- **`.recipe.world`**, from "Export > Recipe", is the header alone: the seed,
  parameters and edits, a few kilobytes to share. Opening it runs the whole
  pipeline, then names in the status line any stage whose output is not what it
  was when saved. Only the same build in the same browser is sure to give the
  same world: a changed generator makes another one, and another browser may
  round some last digits differently, which is reported too but does not show.
- **Planets saved when they stopped at 85 degrees** are upgraded when opened,
  whichever the format: they keep their seed, parameters,
  control points, and the names of their regions and plates, and everything from
  the regions on is generated again, up to the poles. Coasts, mountains and
  rivers change in detail. Edits of river nodes, skeleton anchors and valleys no
  longer find what they name; they stay in the log, and the status line counts
  them.
- **`.world.json`**, the format before, still opens. Exporting it again converts
  it. The file's first bytes tell the formats apart, not its name.
- A build from before version 2 cannot open a `.world` file.

## Map images and heightmaps

"Export" in the World panel also saves what other tools read:

- **Map image**: the map as it is on screen, as a PNG at one, two or three times
  the screen's resolution. Handles, the selection, the pin and the ruler are left
  out. The map itself is drawn again for it, with relief tiles that have as many
  more pixels at the same level of detail, and put back after.
- **Heightmap**: the whole world's elevation as a 16-bit greyscale PNG, up to
  4096 pixels, sampled from the close-zoom detail by the tile workers, band by
  band between the map's own tiles. How to read the heights back, and to import
  it into QGIS or a game engine: [docs/heightmaps.md](docs/heightmaps.md).

The code is in `src/lib/rendering/export/`.

## Saved worlds

The browser keeps the last ten worlds, in its IndexedDB. The welcome card offers
to continue the last one, "Recent worlds" in the World panel lists them all, and
after a world is replaced, the status line has a button to go back to it. Nothing
leaves the browser.

**The browser's copy is not a backup.** Browsers may clear a site's storage when
the disk is full, and Safari does so after some days without a visit. Clearing
the site's data removes it too. Export the worlds you want to keep.

- The last two worlds are kept whole, as Export writes them, so they open exactly
  as they were, even after an update of the app. Older ones are kept as recipes,
  and regenerated when opened.
- A world is saved between runs, never half made. Its files are made on a thread
  of their own (`src/lib/editor/storage/`), to which it is copied a few
  milliseconds at a time.
- Closing the page asks for confirmation only while the last changes are not
  saved.
- Two tabs never overwrite each other's worlds: a world already open in one is
  saved as a new one in the other.
- When the browser cannot save, as in some private windows, the status line says
  so once, and the editor asks before edits that were not exported are lost.

## Known simplifications

- Region adjacency comes from the Delaunay triangulation, not from comparing
  clipped cell boundaries. The two differ only for cells whose shared Voronoi
  edge falls entirely outside the clip box.
- Erosion is the skeleton's: detachment-limited stream power on its points, and
  only in the mountains - plains are not eroded at all, and nothing creeps down
  hillslopes beyond the finishing erosion at close zoom.
- Sediment is laid down in one pass, on the finished mountains: a graded fill,
  not a landscape that evolves. About a twentieth of the rock cut away is kept,
  and rivers never cut into it again on the stored grid.
- Delta lobes are up to 3 m high and six cells long, whatever the waves, the
  tides or the drift along the shore.
- Glaciers and rain-driven erosion follow a first climate on cells of about
  100 km, over the mountains before their valleys are cut. It is not worked out
  again on the final relief, so it can differ from the climate stage's, most of
  all inside the ranges. Ice is carried down the skeleton's valleys as a mass
  balance, not an ice-flow model; there are no moraines or fjords, and ice does
  not move the coast. A lake covers at least three stored cells, about 26 km
  each, so glacial lakes are great piedmont lakes, never cirque tarns.
- The calibration bands are medians over a handful of windows on a few seeds:
  a single seed can leave a band (one region seed has 2,033 m of relief
  within 5 km against at most 2,000 m), the shares steeper than 45° and
  flatter than 5° have no published source, and close-zoom tributaries stop at
  a spacing of 0.4 km, where real first-order valleys are finer.
- Outside the skeleton, elevation comes from a province mask (how calm
  or mountainous a place is), fBm blended towards ridged noise, a redistribution
  exponent and terracing, with a short coastal ramp that only takes elevation to
  zero at the shore. Tuning it is a matter of the `height` stage parameters:
  `reliefVariation` and `reliefScale` decide whether plains and ranges are
  distinct places, `redistribution` broadens lowlands, `terraceStrength` and
  `terraceSteps` cut plateaus, and `warpStrength` breaks up the isotropic look
  of raw noise. Setting relief variation, terracing, warp and redistribution to
  their neutral values gives back uniform terrain everywhere.
- The land mask is drawn from the region polygons, with their borders bent by
  noise so the coast does not trace them exactly, on the elevation's grid. A
  manual land/ocean override stamps that region's own, unbent polygon into the
  mask, so an overridden region keeps a polygon-shaped coastline, an honest
  reflection of a per-region decision. The override also makes the region
  continental or oceanic crust for the plates, and reaches the elevation when
  the stages after the mask regenerate: it never edits the elevation itself.
- Field rasters other than relief go to MapLibre as a PNG data URL on an image
  source.
  Rows are sampled at Mercator-spaced latitudes so the raster lines up with the
  vector regions rather than drifting near the top and bottom of the world.
- Two things at close zoom still follow an Earth-like snowline by latitude: the
  snow drawn on a world without a climate, and which valleys of the finer relief
  get the shape of a glacier's trough.
- At close zoom biomes stop at the detailed coast but keep their stored borders
  between each other, and a delta's branches keep their stored lines.
- 3D relief is raised by elevation tiles built in the same worker, on the same
  lattice and from the same elevation as the relief tiles, which share it. Its
  light is the map library's own hillshade, so the shading looks a little
  different from the flat map's - shadows are bluer, steep ground is not
  darkened further - and as that hillshade keeps slopes in 8 bits, nearly flat
  ground, snow above all, shows faint darker patches from about zoom 9.
- Climate walks the air along each row with a fixed wind and seasons (the
  warmest and coldest month, from the orbit, damped by the ocean's thermal
  inertia): no monsoons, no transport between latitudes but a blur, and the
  temperatures do not feel the conserved rain. The walk keeps its water, but
  the lakes that feed it are an estimate made before the water stage: on a
  continent the lakes drawn can cover half as much again, or half as much.
- Only the skeleton, height, flow and climate stages run off-thread. The land
  mask and river extraction stay on the page's thread. Per-cell kernels are
  split across threads (`src/lib/world/parallel`), in the browser and with
  `npm run bench -- --threads`, with identical output. The threads share one
  copy of a world's fields only where the page is served with
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`, as `npm run dev` and
  `npm run preview` do. Without them each thread gets its own copy, which is
  slower but gives the same world.
- Generation has a time budget, checked by `npm run budget` on the three
  presets: a region within 1.5 s, a continent within 2.2 s, a planet within
  6.5 s, on threads and on the reference machine (an Apple M3 Pro). These are
  set just above what generation takes, to catch it getting slower. The goals
  are 1, 2 and 5 s; `docs/relief-skeleton/performance.md` records where the
  time goes. Neither the unit tests nor GitHub check them, since they only
  mean something on that machine.
- Water spreads over several neighbours only on open ground that has not
  gathered a channel. From there on, and in filled hollows and the skeleton's
  valleys, routing is D8: each cell sends all its water to one neighbour, which
  keeps channels crisp, and a river splits only in a delta.
- Depression filling is priority-flood with an epsilon gradient, so flow
  routing drains every basin; the water stage then decides which keep a lake.
  Inside a basin water still follows the filled surface, so an open lake's
  flats can carry water to the rim without passing through the lake. A closed
  basin is corrected for this - whatever misses the lake carries nothing - but
  nothing is rerouted towards the lake.
- Potential evaporation comes from temperature and day length alone
  (Thornthwaite), without wind or dry air, so it is too low in hot deserts;
  lakes and channel losses there are smaller than they should be.
- Field samples sit at cell centres, and `ScalarField.sample` reads them that
  way. Treating them as corner values shifts every field half a cell against the
  geometry drawn over it.
