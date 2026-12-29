# map-export Specification

## Purpose

Defines how the map and the terrain leave the app in formats other tools read: a picture of the map as it is shown, and a heightmap of the whole world with real heights.

## Requirements

### Requirement: Map image

The editor SHALL save the map as a PNG image of what is on screen, with the layers, projection, tilt and rotation shown, at one, two or three times the screen's resolution. Every tile in view SHALL be drawn first. Handles, the selection, the hovered outline, the pin, the ruler and the map's buttons SHALL be left out, and SHALL be back once the image is saved. When the device cannot draw the size asked for, the image SHALL be made at the largest size it can, and the status line SHALL give that size.

#### Scenario: What is on screen

- **WHEN** a world is shown on the globe with contours, and a map image is saved at twice the screen's resolution
- **THEN** a PNG twice as wide and twice as high as the map is downloaded, showing the same globe, position and contours

#### Scenario: Without the tools

- **WHEN** control point handles are shown, a region is selected and a pin is dropped, and a map image is saved
- **THEN** the image shows none of them, and all three are on the map afterwards

### Requirement: Heightmap

The editor SHALL save the elevation of the whole world as a 16-bit greyscale PNG, with 1024, 2048 or 4096 pixels along its longer side. The image SHALL cover the world's extent edge to edge, north up, each pixel the same number of degrees wide and high. Its elevation SHALL be the one the map draws at the level of detail that matches a pixel, with each lake level at its water surface.

The lowest elevation in the image SHALL be black and the highest white, with even steps between. Both SHALL be given in metres in the file's name and inside the file. "Flatten the sea" SHALL raise everything below sea level to 0 m.

#### Scenario: Heights come back

- **WHEN** a region's heightmap is saved, and a pixel is turned back into metres with the lowest and highest elevation given
- **THEN** it is within 1 m of the elevation the map's detail gives at that pixel's centre

#### Scenario: Finer with size

- **WHEN** a region's heightmap is saved at 1024 and at 4096 pixels
- **THEN** the larger one holds ridges and valleys that the smaller one, enlarged, does not

#### Scenario: Flattening the sea

- **WHEN** a heightmap is saved with "Flatten the sea"
- **THEN** its lowest elevation is 0 m and every pixel at sea is black

### Requirement: Exports do not get in the way

Making a heightmap SHALL show its progress, SHALL leave the map usable, and SHALL be cancellable. Neither export SHALL change the world, its edit log or the view. Both SHALL only be offered between runs, once there is a world. If the world changes while a heightmap is made, the export SHALL stop and say so, rather than mix two worlds.

#### Scenario: Cancelled

- **WHEN** a heightmap is cancelled while it is being made
- **THEN** no file is downloaded and the map works as before

#### Scenario: The world changes meanwhile

- **WHEN** a control point is moved while a heightmap is being made
- **THEN** no file is downloaded and the status line says why
