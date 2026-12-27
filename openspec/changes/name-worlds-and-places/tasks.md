# Tasks

## 1. In the world model

- [ ] 1.1 Add the edits for the world's name and for labels, and reading the labels from the log (design §1, §4). Verify with "Names survive regeneration", "Names in a recipe" and "An edit on a label that is gone" as unit tests, and that no stage's hash changes.
- [ ] 1.2 Add their cases to the undo tests of `undo-edits`. Verify that each kind goes back and forth.

## 2. Font

- [ ] 2.1 Build the ranges of design §5 from the pinned font. Verify that the script writes the present `0-255.pbf` byte for byte, that `glyphs.test.ts` covers the new ones, and by looking at "Łódź", "Αθήνα", "Київ" and "Đà Nẵng" on the map.

## 3. On the map

- [ ] 3.1 Draw labels by kind and size on the flat map, the globe and 3D relief, over far and close zoom alike, with "Labels" in the layers menu. Verify with "Sizes by zoom" and "Hiding labels", and with 1,000 labels on a planet panning as smoothly as without.
- [ ] 3.2 Add, select, drag, change and remove labels. Verify with "Naming a place", "Moving a label" and "A letter the map cannot draw", end to end.
- [ ] 3.3 Name the world in the World panel, and exports after it. Verify with "Renaming the world" and "File names".

## 4. Check

- [ ] 4.1 Update the README. Run `npm run check`, lint, the unit and end-to-end suites, and `openspec validate name-worlds-and-places --strict`.
