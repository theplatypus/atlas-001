# Tasks

## 1. Heightmap

- [ ] 1.1 Write the 16-bit PNG encoder (design §4). Verify by decoding its output with an independent decoder: size, every value and the text, for odd widths and a single row.
- [ ] 1.2 Sample the elevation in bands on the tile workers (design §2, §5). Verify with "Heights come back" and "Finer with size", that bands meet without a seam, and that a planet's first and last columns continue each other.
- [ ] 1.3 Add progress, cancelling and stopping when the world changes. Verify with "Cancelled" and "The world changes meanwhile".
- [ ] 1.4 Time 1024, 2048 and 4096 on the three presets in the built app, and record it in the design. Verify that the map can still be panned meanwhile.

## 2. Map image

- [ ] 2.1 Capture the map in a frame (design §1). Verify with "What is on screen" and "Without the tools" on the flat map, the globe and tilted 3D relief, and that a failed capture leaves the map as it was.
- [ ] 2.2 Make images larger than the graphics card allows at the largest size possible, and say so. Verify with a forced low limit.

## 3. Menu

- [ ] 3.1 Put the two exports in an Export menu with the world file and recipe. Verify that the existing export tests pass with no change but how the menu is opened, and that the menu works by keyboard.
- [ ] 3.2 Write the page on using a heightmap elsewhere. Verify by importing one into a game engine and into QGIS following only that page: a known summit has its height within 1 m.

## 4. Check

- [ ] 4.1 Run `npm run check`, lint, the unit and end-to-end suites, and `openspec validate export-images-and-heightmaps --strict`.
