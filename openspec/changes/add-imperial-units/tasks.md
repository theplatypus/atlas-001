# Tasks

## 1. Units

- [ ] 1.1 Add the imperial column to the table of quantities, with its texts in both languages (design §2). Verify with unit tests of every kind in both units and languages, that each value read back is the value written, and with "A temperature and a difference" and "Feet in French".
- [ ] 1.2 Add the setting to the preferences, with its memory (design §1). Verify with "Metric at first", "Changing units" and "Remembered".

## 2. Parameters

- [ ] 2.1 Compare parameters exactly, and ignore a field confirmed unedited (design §4). Verify in metric that a perihelion of 285° takes effect, that confirming each of the four defaults off their steps changes nothing, and that no parameter of a new world is marked as changed.
- [ ] 2.2 Type and slide in the chosen units, with round steps (design §3). Verify with "Typed in feet", "Slid in feet", "A field left as it was" and "Switching back and forth", and with a unit test that every parameter's imperial step is round, no coarser than the metric one, and lets both ends be reached.
- [ ] 2.3 Show the wiki's facts in the chosen units. Verify with "Facts in feet".

## 3. The map

- [ ] 3.1 Offer contour intervals in pairs and accept decimals in tile addresses (design §5). Verify with "Contours in feet" and "Back to metres", that a tile asked for at 304.8 m has levels at multiples of 304.8, and that an address with something left over is refused.
- [ ] 3.2 Label contours in feet, and convert the ruler and the legends. Verify with "Heights in feet" and "Measuring in miles".

## 4. Check

- [ ] 4.1 Show every panel in imperial, in both languages, at the smallest supported width. Verify that no metric unit is left but those the spec keeps, and that nothing is cut off.
- [ ] 4.2 Export one world in each of the units. Verify with "The same file".
- [ ] 4.3 Update the README. Run `npm run check`, lint, the unit and end-to-end suites, and `openspec validate add-imperial-units --strict`.
