# Tasks

## 1. The mechanism

- [x] 1.1 Add the catalogues, the choice and its memory, and the page's `lang` (design §1, §3). Verify with "English at first" and "Remembered", that a key missing from `fr.ts` fails `npm run check`, and that French is not fetched while English is shown.
- [x] 1.2 Add the module that writes and reads numbers and units, by kind of quantity, and the fixed list of units parameters declare (design §4, §5). Verify that an unknown unit fails `npm run check`, that every °C parameter is a temperature or a difference as its summary says, and with unit tests in both languages for every kind, ranges, plurals at 0, 1 and 2, and reading "1,200", "1 200,5" and "abc".

## 2. English through the catalogue

- [x] 2.1 Move the texts of the components, store, place details, ruler and wiki frame into `en.ts`. Ids stay as they are, and a parameter is named by its label (design §6). Verify that the existing end-to-end tests pass with no change but to the numbers they expect, listed here, and that a test finds no text left in a component's markup, `/lab` aside.
  - `plates.spec.ts`: "cm/yr" is now "cm/y", as `Intl` writes it, in two places.
  - `skeleton.spec.ts`: the heights of a valley's bed and a ridge's crest may group their thousands ("1,234 m").
  - `terrain3d.spec.ts`, `zoomDetail.spec.ts`: an elevation and a depth are read with their thousands grouped.
- [x] 2.2 Write every number shown through the module, naming its kind and never a unit, and turn the number fields into text fields. Verify with "A decimal comma", the scenarios of "Number parameters as sliders", and a test that forbids other formatting and units written in the catalogue's texts or in components, `/lab` aside.
- [x] 2.3 Give the errors a user can cause a message of their own: not a world file, damaged, from a newer version, a stage that failed. Verify by importing one of each.

## 3. French

- [x] 3.1 Write the glossary, from the terms used in the parameters, stages and biomes. **Owner:** agree on it.
  - Written in `docs/languages/glossary.md`. The owner found the translations, which use its terms, good (2026-12-28).
- [x] 3.2 Translate the catalogue, parameters, groups, search words, stages and biomes. Verify that none is missing, that no two parameters share a French label, that no summary is over 110 characters, and with "Searching in French", "A status message about a parameter" and "A status message about an id".
- [x] 3.3 Rebuild what Svelte does not (design, Risks). Verify with "Changing language" with a pin dropped, a region selected and a layer menu open.
- [x] 3.4 Mark wiki pages that have no French yet. Verify with "A page not translated yet".
- [x] 3.5 **Owner:** read the whole interface in French. Verify that every remark is settled here.

  - Read on 2026-12-28: the translations are good, and ids and seeds stay as they are. Three remarks, about where things are:
    - the choice of language on the welcome card is a menu with flags;
    - the language and the map detail are preferences, in a menu of their own beside the layers menu;
    - the wiki is to be translated too: `translate-wiki`.

## 4. Check

- [x] 4.1 Look at every panel in French at the smallest supported width, and keep the screenshots in `docs/languages/`. Verify that nothing is cut off or overlaps.
  - Looked at in a window 900 wide, the narrowest the tests use, where the panels open one at a time.
  - Found and fixed: the Import button was cut off, a stage's details were squeezed to one letter a line, and the last two kinds of handle were out of the menu. Handles are now six buttons on two rows, in English too.
- [x] 4.2 Export one world in each language. Verify with "The same file".
- [x] 4.3 Describe how to add a text and a language in the README. Run `npm run check`, lint, the unit and end-to-end suites, and `openspec validate add-languages --strict`.
