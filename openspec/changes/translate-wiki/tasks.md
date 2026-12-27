# Tasks

## 1. Pages by language

- [ ] 1.1 Pick pages, part names and diagrams by language (design §1, §4). Verify that English pages render as before, and that a French page is fetched only when it is opened in French.
- [ ] 1.2 Run the wiki's tests for each language, allowing pages not there yet, and add the check of design §2 with its command. Verify that it fails after an English page is edited, and passes once the hash is renewed.

## 2. French

- [ ] 2.1 Translate climate, land and terrain, with the diagrams they use. Verify with the wiki's tests. **Owner:** read each page, and settle every remark before it is merged.
- [ ] 2.2 Translate plates, volcanoes, valleys and rivers, in the same way.
- [ ] 2.3 Translate biomes, drawing and quality, in the same way.

## 3. Check

- [ ] 3.1 Stop allowing missing pages in the tests. Verify with "Every topic in every language" and "Diagrams in French", and that every outside link answers.
- [ ] 3.2 Run `npm run check`, lint, the unit suite, the wiki's end-to-end tests and `openspec validate translate-wiki --strict`.
