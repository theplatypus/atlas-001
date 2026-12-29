# Using a heightmap in another tool

**Export > Heightmap** in the World panel saves the elevation of the whole world
as a PNG image, for game engines, 3D tools and GIS.

## What the file holds

- One channel of grey, 16 bits a pixel: 0 (black) to 65,535 (white). A tool that
  reads it as an 8-bit image keeps 256 steps only, and the ground comes out in
  terraces.
- Black is the lowest elevation in the image and white the highest, with even
  steps between:

  ```
  metres = lowest + pixel / 65535 × (highest - lowest)
  ```

- Both are in the file's name. `….heightmap_2048x1365_-4582.7m_to_6546.8m.png`
  goes from -4582.7 m to 6546.8 m. They are also inside the file, to the
  millimetre, as PNG texts named `Minimum elevation (m)` and
  `Maximum elevation (m)`, beside `Extent (west south east north)` in degrees.
- North is up, and the image covers the world edge to edge. A pixel is the same
  number of degrees wide and high, to within the rounding of the image's sides
  to whole pixels. So the land is stretched east to west away from the equator:
  twice as wide as it should be at 60 degrees.
- The sea floor is included, below 0 m. **Flatten the sea** puts everything below
  sea level at 0 m, and black is then 0 m. Lakes are level at their surface, not
  at their bed.
- A larger heightmap has finer ground, not a smoother copy: its detail is the one
  the map shows at that scale. At 4096 pixels a pixel of a region is about 1.6 km
  at the equator, and one of a planet about 10 km.

The extent of the ready-made sizes, in degrees:

| World     | West | South | East | North |
| --------- | ---- | ----- | ---- | ----- |
| Region    | -30  | 10    | 30   | 50    |
| Continent | -60  | -10   | 60   | 70    |
| Planet    | -180 | -90   | 180  | 90    |

The World panel shows the footprint of a custom world.

## QGIS

QGIS shows the file as it is, but as plain numbers from 0 to 65,535 and at no
place on Earth. Convert it once. The names below are those of QGIS in English:

1. Start a new project, and drag the heightmap from its folder onto the map. If
   QGIS asks for a coordinate system, take `EPSG:4326`.
2. Open **Processing > Toolbox**, type `gdal:translate` in its search box, and
   double-click the tool it finds. **Raster > Conversion > Translate (Convert
   Format)…** opens the same one.
3. _Input layer_: the heightmap.
4. _Override the projection for the output file_: `EPSG:4326`.
5. Unfold _Advanced Parameters_. In _Additional command-line parameters_, put the
   lowest and highest elevation from the file's name, then the west, north, east
   and south of the world, in this order:

   ```
   -scale 0 65535 -4582.7 6546.8 -a_ullr -30 50 30 10
   ```

6. _Output data type_, in the same place: `Float32`.
7. Leave _Converted_ empty for a temporary layer, or give a file ending in `.tif`.
   Click **Run**, then **Close**. An error in the log about a missing
   transformation is about the PNG, which has no place on Earth yet.
8. A layer named _Converted_ appears, often out of view: right-click it in the
   _Layers_ panel, **Zoom to Layer**, and untick the PNG's layer.

The new layer is in metres, and in place. To read a height, click the _Converted_
layer in the panel, take the **Identify Features** tool, and click the map. To
check the conversion, compare the layer's lowest and highest values (right-click,
**Properties**, then _Information_) with the ones in the file's name.

The app gives the height of a place too, with a right-click on its map, but at the
detail of the current zoom: a summit gains height as you zoom in, in steps, by
hundreds of metres for the sharpest. One of these steps is the heightmap's.

## Godot

[Godot](https://godotengine.org) is a free, open-source engine. It has no terrain
of its own: these steps use the [Terrain3D](https://github.com/TokisanGames/Terrain3D)
plugin. They were tried with Godot 4.8 and Terrain3D 1.1.

Godot reads every PNG at 8 bits, in terraces. Give it 16-bit RAW instead, which
QGIS can write:

1. In QGIS, **Raster > Conversion > Translate (Convert Format)…**, with the
   heightmap itself as the _Input layer_, not a layer already in metres.
2. _Output data type_, under _Advanced Parameters_: `UInt16`. Leave _Additional
   command-line parameters_ empty.
3. _Converted_: a file ending in `.bil`. Run, then rename that file to end in
   `.r16`.

Then, in a Godot project:

1. Copy the plugin's `addons/terrain_3d` folder into the project's `addons`, turn
   it on under **Project > Project Settings > Plugins**, and restart Godot.
2. Open `addons/terrain_3d/tools/importer.tscn` and select its _Importer_ node.
3. In the inspector, under _Import File_:
   - _Height File Name_: the `.r16` file.
   - _R16 Range_: the lowest and highest elevation from the file's name, here
     `-4582.7` and `6546.8`.
   - _R16 Size_: the width and height from the file's name, here `2048` and
     `1365`.
   - _Import Position_: `0`, `0`, the north-west corner. Every size fits from
     there.
   - _Height Scale_: `1` keeps the heights in metres.
4. **Run Import**. Sea level is at Y = 0, east is +X and north is -Z.
5. Set _Destination Directory_ to an empty folder of the project, then **Save to
   Disk**.

A pixel becomes 1 m of ground, and stands for kilometres: at a _Height Scale_ of
`1` the relief is all spikes. For true proportions, divide 1 by the metres in a
pixel, about `0.0003` here; `0.02` gives relief that stands out.

## Unreal Engine

These steps have not been tried.

Unreal reads 16-bit greyscale PNG files as landscapes. At a Z scale of 100 it
spreads the 65,536 steps over 512 m, with the middle one at the landscape's own
height.

1. In **Landscape** mode, **Manage > New**, choose **Import from File** and give
   the heightmap as the _Heightmap File_.
2. _Scale Z_: `(highest - lowest) × 100 / 512`. From -4582.7 m to 6546.8 m, that
   is `2173.73`.
3. _Location Z_, in centimetres: `(highest + lowest) / 2 × 100`, here `98205`. Sea
   level is then at Z = 0.
4. _Scale X_ and _Scale Y_: the size of a pixel in centimetres. A world is
   thousands of kilometres across, more than a landscape is made for: take a
   smaller size, and divide _Scale Z_ and _Location Z_ by as much, or by less for
   relief that stands out.
5. **Import**.

Unreal has its own landscape sizes, and crops or pads an image of another size:
it offers the nearest one under _Overall Resolution_.

## Other tools

Any tool that reads 16-bit greyscale PNG needs the same two things: the height
of the terrain, `highest - lowest`, and where its foot stands, `lowest`. Load the
image as data (often called "Non-Color" or "Linear"), not as a picture: a colour
profile would bend the heights.

For a tool that wants RAW files (`.r16`), convert the heightmap with QGIS as for
Godot. The values are little-endian.
