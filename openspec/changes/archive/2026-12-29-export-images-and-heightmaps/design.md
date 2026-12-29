# Design

## Context

- MapLibre draws to a WebGL canvas that is cleared after each frame. Reading it later gives an empty image unless the map is set to keep its buffer, which slows every frame.
- `setPixelRatio` changes the resolution of a live map, and `maxCanvasSize` caps it, at 4096 pixels a side by default.
- The browser's own PNG encoder writes 8 bits a channel: 256 steps, or about 35 m each on a world from -5,000 to 4,000 m.
- Stored elevation is coarse: 256 by 171 cells on a region. The map's detail comes from `WorldDetail.elevation(lon, lat, level)`, which the tile workers hold.

## Goals / Non-Goals

**Goals:**

- The image is what is on screen; the heightmap is the ground the map draws.
- No cost while nothing is exported.

**Non-Goals:**

- The same bytes on every machine for the map image, which the graphics card draws.

## Decisions

### 1. Capture inside a frame

Hide the handles and selection, raise the pixel ratio, wait until every tile is in, then ask for one more frame and read the canvas in its `render` event, while its content still stands. Then put everything back, also when it fails. Labels and tiles are drawn for the higher resolution, not enlarged.

MapLibre picks tiles by zoom alone, so a higher pixel ratio sharpens vector tiles but only enlarges the relief's. During the capture the worker therefore builds relief tiles with two or three times the pixels each way, of the same ground at the same level of detail: a finer level would no longer match the coast and rivers drawn over it. This takes four or nine times as long. Visibility asked of a hidden layer meanwhile is applied after, and the page's colour is laid under the map, which is transparent around a globe.

The cap is raised for the capture to what the graphics card allows. When that is less than was asked for, the image is made at the largest size possible and the status line says which.

_Alternative: keep the drawing buffer._ One line, but it slows the map all the time for a rare action.

_Alternative: a second, hidden map._ It would allow any size, but doubles the graphics memory and has to repeat every layer's setup, which lives in `MapView.svelte`.

### 2. The heightmap covers the whole world, in degrees

One pixel is the same number of degrees both ways, north up, the world's extent edge to edge, sampled at pixel centres. This is the plainest projection to describe and what GIS tools expect of a raster without one. Far from the equator it is stretched east to west, as the world's own grid is, and the docs say so.

The level of detail is the one whose cells match a pixel, so a larger heightmap has finer ground, not a smoother copy.

_Alternative: the current view._ Useful for close-ups, but it brings the map's projection and tilt into what should be plain data. It can come later as a choice.

### 3. All 16 bits, with the scale beside them

Black is the lowest elevation and white the highest, which engines expect, at about 0.14 m a step over 9,000 m. Both are written to the file's name and as PNG text, and a pixel is `min + value / 65535 × (max - min)`. Lakes are level at their water surface, as in 3D relief. "Flatten the sea" sets the minimum to 0 m.

_Alternative: fixed steps of a metre._ No scale to carry around, but the image looks flat grey, and tools that stretch it lose the heights anyway.

### 4. A small PNG encoder of our own

A 16-bit greyscale PNG is a signature, a header, one compressed block and checksums. The browser's built-in `CompressionStream` already writes the compression PNG wants, so this is some tens of lines and no dependency.

### 5. In bands, on the tile workers

The height is sampled in bands of rows spread over the workers that build tiles, which hold the world's detail. The minimum and maximum come back with each band, then a worker made for it turns metres to grey and encodes: Chrome compresses on the thread that asks, which held the page for half a second at 4096. A relief tile of 256 by 256 takes about 35 ms, so 4096 by 2731, about 170 tiles' worth, should take 6 s on one worker. The map keeps drawing between bands, and the export can be cancelled.

**Measured** in the built app on 2026-12-29, in Chromium on an M3 Pro (11 cores, four tile workers), world `bench-2`, from the click to the download. Other work kept the machine busy (load average about 39), so an idle one should do better.

| World     | 1024  | 2048  | 4096  |
| --------- | ----- | ----- | ----- |
| Region    | 0.1 s | 2.2 s | 6.6 s |
| Continent | 0.1 s | 0.3 s | 4.1 s |
| Planet    | 0.4 s | 3.1 s | 2.9 s |

The map was panned all through each 4096: the median frame took 8 ms, and the longest 18, 13 and 134 ms. An image of high mountains at three times the resolution took 27 s on the same busy machine, most of it in relief tiles.

## Risks / Trade-offs

- [Several seconds at the largest size, longer on slow machines] → Show progress and allow cancelling. Default to 2048.
- [A world edited while its heightmap is made] → Bands carry the world's version, as tiles do. If it changes, the export stops and says so.
- [Tools read the image upside down or guess the scale] → The docs give the exact steps for Godot and QGIS. Tried with their own import tools run from scripts: seven summits of a region at 2048 pixels, from 425 m to 6,547 m, came back within 0.09 m in both. Godot reads PNG at 8 bits, up to 14 m off, so its steps go through 16-bit RAW. The steps for Unreal are untried.
