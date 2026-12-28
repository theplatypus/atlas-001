# Tasks

## 1. Pages by language

- [x] 1.1 Pick pages, part names and diagrams by language (design §1, §4). Verify that English pages render as before, and that a French page is fetched only when it is opened in French.
  - No page is fetched before the wiki opens, and then only the one shown, in the language shown.
- [x] 1.2 Run the wiki's tests for each language, allowing pages not there yet, and add the check of design §2 with its command. Verify that it fails after an English page is edited, and passes once the hash is renewed.
  - `npm run wiki:reviewed -- <topic>`. The check failed on three pages when their English was corrected, and passed once they were reviewed.

## 2. French

- [x] 2.1 Translate climate, land and terrain, with the diagrams they use. Verify with the wiki's tests. **Owner:** read each page, and settle every remark before it is merged.
  - Translated on 2026-12-28, with their diagrams, and passing the tests. The owner read the ten pages and found them good, with no remarks (2026-12-28).
- [x] 2.2 Translate plates, volcanoes, valleys and rivers, in the same way.
  - The same. The English was corrected where it did not say what the generator does: an overflowing lake sits at the level of the cut, not below it (valleys, rivers), and of two oceanic plates the denser one gets the trench (plates).
- [x] 2.3 Translate biomes, drawing and quality, in the same way.
  - The same. The English link to Robert Whittaker led to a list of people of that name.

## 3. Check

- [x] 3.1 Stop allowing missing pages in the tests. Verify with "Every topic in every language" and "Diagrams in French", and that every outside link answers.
  - 142 of the 144 outside links answered. The other two are in the English pages too: NOAA turns automated requests away, and the publisher's site was down for the one to Morgan 1971, whose DOI is valid.
- [x] 3.2 Run `npm run check`, lint, the unit suite, the wiki's end-to-end tests and `openspec validate translate-wiki --strict`.
