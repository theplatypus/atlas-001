# Tasks

## 1. The mechanism

- [ ] 1.1 Add the catalogues, the choice and its memory, and the page's `lang` (design §1, §3). Verify with "English at first" and "Remembered", that a key missing from `fr.ts` fails `npm run check`, and that French is not fetched while English is shown.
- [ ] 1.2 Add the module that writes and reads numbers and units (design §4, §5). Verify with unit tests in both languages for every unit the app shows, ranges, plurals at 0, 1 and 2, and reading "1,200", "1 200,5" and "abc".

## 2. English through the catalogue

- [ ] 2.1 Move the texts of the components, store, place details, ruler and wiki frame into `en.ts`. Verify that the existing end-to-end tests pass with no change but to the numbers they expect, listed here, and that a test finds no text left in a component's markup.
- [ ] 2.2 Write every number shown through the module, and turn the number fields into text fields. Verify with "A decimal comma", the scenarios of "Number parameters as sliders", and the test that forbids other formatting.
- [ ] 2.3 Give the errors a user can cause a message of their own: not a world file, damaged, from a newer version, a stage that failed. Verify by importing one of each.

## 3. French

- [ ] 3.1 Write the glossary, from the terms used in the parameters, stages and biomes. **Owner:** agree on it.
- [ ] 3.2 Translate the catalogue, parameters, groups, search words, stages and biomes. Verify that none is missing, that no two parameters share a French label, that no summary is over 110 characters, and with "Searching in French".
- [ ] 3.3 Rebuild what Svelte does not (design, Risks). Verify with "Changing language" with a pin dropped, a region selected and a layer menu open.
- [ ] 3.4 Mark wiki pages that have no French yet. Verify with "A page not translated yet".
- [ ] 3.5 **Owner:** read the whole interface in French. Verify that every remark is settled here.

## 4. Check

- [ ] 4.1 Look at every panel in French at the smallest supported width, and keep the screenshots in `docs/languages/`. Verify that nothing is cut off or overlaps.
- [ ] 4.2 Export one world in each language. Verify with "The same file".
- [ ] 4.3 Describe how to add a text and a language in the README. Run `npm run check`, lint, the unit and end-to-end suites, and `openspec validate add-languages --strict`.
