# Proposal

## Why

A world can only leave the app as a file that only the app reads. The two things people make worlds for, a map to show and ground to build on in another tool, both end in a screenshot today, and a screenshot carries no heights.

## What Changes

- **Map image.** Saves the map as it is on screen, its layers, projection and 3D relief included, as a PNG at one, two or three times the screen's resolution. Handles, the selection, the pin and the ruler are left out.
- **Heightmap.** Saves the whole world's elevation as a 16-bit greyscale PNG, 1024, 2048 or 4096 pixels along its longer side, with the detail the map would show at that scale. Game engines, 3D tools and GIS read this format.
- **Heights that can be used.** The lowest and highest elevation are in the file's name and written inside it, so another tool can turn grey back into metres. "Flatten the sea" puts everything below sea level at 0 m.
- **One Export menu** in the World panel holds the two, beside the existing world file and recipe.

## Capabilities

### New Capabilities

- `map-export`: saving the map as an image and the terrain as a heightmap, for use outside the app.

### Modified Capabilities

_None._ World files and recipes export as they do today.

## Impact

- **Code:** new `src/lib/rendering/export/` (the PNG encoder and the heightmap's sampling), a request of its own in `tiles/tile.worker.ts`, which already holds the world's detail, capturing the map in `MapView.svelte`, and the menu in `WorldPanel.svelte`.
- **Dependencies:** none added.
- **Docs:** a wiki or README page on importing the heightmap, with its scale.
- **Not in this change:** GeoTIFF, meshes, vector formats such as SVG or GeoJSON, biome and climate rasters, print layouts with a legend, and images larger than the screen times three.
- **Coordination:** labels from `name-worlds-and-places` appear in map images with nothing more to do. `spherical-grid` extends a planet to the poles, and its heightmap with it.
